// Work that runs after the response is ready (auto-send mail, PDF copies to SharePoint).
// The local server lets it run; the Functions adapter waits for it before finishing the request,
// because a function instance may be frozen as soon as it answers.
const tasks = new Set();
export function track(promise) {
  const p = Promise.resolve(promise).catch(() => {}).finally(() => tasks.delete(p));
  tasks.add(p);
  return p;
}
export async function drain() {
  while (tasks.size) await Promise.all([...tasks]);
}
