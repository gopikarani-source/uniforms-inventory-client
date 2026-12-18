// SharePoint driver: the whole database is one JSON file in a SharePoint document library, through Microsoft Graph.
//   <library>/Data/uniforms-db.json   the database (written with If-Match so a newer copy is never overwritten)
//   <library>/Backups/                daily copies, pre-migration and conflict copies
//   <library>/Documents/              PDF copies of POs and DCs
// Permissions: Sites.Selected (application), write on this one site only.
import { config } from '../config.js';
import { graph, GraphError } from '../graph.js';

export class ConflictError extends Error {
  constructor() {
    super('The data file in SharePoint was changed by someone else since it was loaded.');
    this.conflict = true;
  }
}

const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

export function sharepointDriver() {
  if (!config.spHost || !config.spSitePath) throw new Error('STORAGE=sharepoint needs SP_HOST and SP_SITE_PATH.');
  let driveId = null;
  const DATA = 'Data/uniforms-db.json';

  async function drive() {
    if (driveId) return driveId;
    const site = await graph(`/sites/${config.spHost}:${config.spSitePath}`);
    const drives = await graph(`/sites/${site.id}/drives`);
    const d = (drives.value || []).find((x) => x.name.toLowerCase() === config.spLibrary.toLowerCase());
    if (!d) throw new Error(`Document library "${config.spLibrary}" not found on ${config.spHost}${config.spSitePath}. Libraries found: ${(drives.value || []).map((x) => x.name).join(', ')}`);
    driveId = d.id;
    return driveId;
  }
  const put = async (path, body, headers = {}, query = '') =>
    graph(`/drives/${await drive()}/root:/${enc(path)}:/content${query}`, { method: 'PUT', body, headers: { 'Content-Type': headers['Content-Type'] || 'application/octet-stream', ...headers } });

  // Graph PUT /content takes at most 4 MB; larger files go through an upload session in 2.5 MB chunks.
  // ifMatch: the eTag the data file must still have (database writes); conflict: 'fail' | 'replace'
  async function uploadLarge(relPath, buf, { ifMatch = null, conflict = 'replace' } = {}) {
    const session = await graph(`/drives/${await drive()}/root:/${enc(relPath)}:/createUploadSession`, {
      method: 'POST',
      headers: ifMatch ? { 'If-Match': ifMatch } : {},
      body: { item: { '@microsoft.graph.conflictBehavior': conflict } },
    });
    const chunk = 327680 * 8; // 2.5 MiB (multiple of 320 KiB required by Graph)
    let last = null;
    for (let start = 0; start < buf.length; start += chunk) {
      const end = Math.min(start + chunk, buf.length);
      const r = await fetch(session.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Length': String(end - start), 'Content-Range': `bytes ${start}-${end - 1}/${buf.length}` },
        body: buf.subarray(start, end),
      });
      if (r.status === 412 || r.status === 409) throw new ConflictError();
      if (!r.ok) throw new GraphError(`Upload chunk ${r.status}: ${await r.text().catch(() => '')}`, r.status);
      if (r.status === 200 || r.status === 201) last = await r.json();
    }
    return last;
  }
  const LARGE = 3.5 * 1024 * 1024;
  const docPath = (name) => `Documents/${String(name).replace(/[\\/:*?"<>|#%]/g, '_')}`;
  const MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
  return {
    name: 'sharepoint',
    sync: false,
    location: `${config.spHost}${config.spSitePath} / ${config.spLibrary}`,
    async load() {
      let meta;
      try {
        meta = await graph(`/drives/${await drive()}/root:/${enc(DATA)}`);
      } catch (e) {
        if (e instanceof GraphError && e.status === 404) return { json: null, etag: null };
        throw e;
      }
      const url = meta['@microsoft.graph.downloadUrl'];
      const r = url ? await fetch(url) : await graph(`/drives/${await drive()}/items/${meta.id}/content`, { raw: true });
      if (!r.ok) throw new Error(`Could not download ${DATA} (${r.status})`);
      return { json: await r.text(), etag: meta.eTag };
    },
    /** current eTag of the data file without downloading it (null when it does not exist yet) */
    async peek() {
      try {
        return (await graph(`/drives/${await drive()}/root:/${enc(DATA)}?$select=eTag`)).eTag;
      } catch (e) {
        if (e instanceof GraphError && e.status === 404) return null;
        throw e;
      }
    },
    async write(json, etag) {
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (etag) headers['If-Match'] = etag;
        const buf = Buffer.from(json);
        const item = buf.length >= LARGE
          ? await uploadLarge(DATA, buf, { ifMatch: etag, conflict: etag ? 'replace' : 'fail' })
          : await put(DATA, buf, headers, etag ? '' : '?@microsoft.graph.conflictBehavior=fail');
        return item?.eTag || null;
      } catch (e) {
        if (e instanceof GraphError && (e.status === 412 || e.status === 409)) throw new ConflictError();
        throw e;
      }
    },
    async backup(name, json) {
      const buf = Buffer.from(json);
      // v3.0.2 passed 'replace' as an eTag here (If-Match: replace), so every large backup failed with 412
      if (buf.length >= LARGE) await uploadLarge(`Backups/${name}`, buf, { conflict: 'replace' });
      else await put(`Backups/${name}`, buf, { 'Content-Type': 'application/json' });
      return `Backups/${name}`;
    },
    async hasBackup(name) {
      try {
        await graph(`/drives/${await drive()}/root:/${enc('Backups/' + name)}`);
        return true;
      } catch (e) {
        if (e instanceof GraphError && e.status === 404) return false;
        throw e;
      }
    },
    async pruneBackups(keep = 30) {
      let list;
      try {
        list = await graph(`/drives/${await drive()}/root:/Backups:/children?$select=id,name&$top=999`);
      } catch {
        return;
      }
      const daily = (list.value || []).filter((f) => /^db-\d{4}-\d{2}-\d{2}\.json$/.test(f.name)).sort((a, b) => a.name.localeCompare(b.name));
      while (daily.length > keep) {
        const f = daily.shift();
        await graph(`/drives/${await drive()}/items/${f.id}`, { method: 'DELETE' }).catch(() => {});
      }
    },
    async saveDocument(name, buffer) {
      const p = docPath(name);
      const type = MIME[String(name).split('.').pop().toLowerCase()] || 'application/octet-stream';
      if (buffer.length >= LARGE) await uploadLarge(p, buffer, { conflict: 'replace' });
      else await put(p, buffer, { 'Content-Type': type });
      return p;
    },
    async readDocument(name) {
      let meta;
      try {
        meta = await graph(`/drives/${await drive()}/root:/${enc(docPath(name))}`);
      } catch (e) {
        if (e instanceof GraphError && e.status === 404) return null;
        throw e;
      }
      const url = meta['@microsoft.graph.downloadUrl'];
      const r = url ? await fetch(url) : await graph(`/drives/${await drive()}/items/${meta.id}/content`, { raw: true });
      if (!r.ok) throw new Error(`Could not download ${name} (${r.status})`);
      return Buffer.from(await r.arrayBuffer());
    },
  };
}
