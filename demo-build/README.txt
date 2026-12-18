Offline demo build (v4.4.2-demo)

  node demo-build/build.mjs     builds ..\Uniforms-Inventory-v4.4.2-DEMO.html from snapshot\db.json
  node demo-build/verify.mjs    opens it from file:// in Edge (set PW_CHANNEL=chrome for Chrome) and checks it

snapshot\db.json is a copy of data\db.json taken 16 Dec 2026, 20:51 IST. To refresh the demo, copy data\db.json
over it and build again. The live data folder is never written to.
The page runs server/app.js in the browser (shims\ replace Node fs/path/crypto/url and Express), in memory only.
Every change request is refused with "Demo, read only". Password hashes are removed from the embedded data.
