let cacheDB = null;
let dbReadyPromise = null;
let fileVersionsReadyPromise = null;

export const ensureDBReady = async () => {
  if (!dbReadyPromise || !fileVersionsReadyPromise) {
    // Cache was disabled or failed - throw a specific error
    throw new Error("Cache not available");
  }
  await Promise.all([dbReadyPromise, fileVersionsReadyPromise]);
};

export const initCache = async (app) => {
  if (!app.useServer) {
    // console.log("📦 IndexedDB cache skipped (local dev mode)");
    return;
  }

  try {
    // Add a timeout so mobile doesn't hang
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("IndexedDB init timeout")), 5000),
    );

    dbReadyPromise = initIndexedDB(app.project);
    fileVersionsReadyPromise = initFileVersions(app, dbReadyPromise);

    await Promise.race([Promise.all([dbReadyPromise, fileVersionsReadyPromise]), timeout]);

    // console.log("📦 IndexedDB cache initialized");
  } catch (err) {
    console.warn("📦 IndexedDB init failed, continuing without cache:", err.message);
    // Don't throw - continue without cache
    dbReadyPromise = null;
    fileVersionsReadyPromise = null;
  }
};

// IndexedDB init
const initIndexedDB = async (appName) => {
  if (cacheDB) return cacheDB;

  const dbName = `${appName}-cache`;
  const dbVersion = 1;

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, dbVersion);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains("splats")) db.createObjectStore("splats");
      if (!db.objectStoreNames.contains("harmonics")) db.createObjectStore("harmonics");
      if (!db.objectStoreNames.contains("models")) db.createObjectStore("models");
      if (!db.objectStoreNames.contains("images")) db.createObjectStore("images");
    };

    request.onsuccess = () => {
      cacheDB = request.result;
      resolve(cacheDB);
    };

    request.onerror = () => reject(request.error);
  });
};

// fileVersions init
const initFileVersions = async (app, dbReady) => {
  await dbReady; // wait for DB directly
  const response = await checkFilesRequest(app);
  app.fileVersions = response?.[app.project] ?? {};
  return app.fileVersions;
};

const getAllFilesFromStore = async (db, storeName) => {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const request = store.openCursor();

    const files = [];

    request.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        files.push(cursor.key);
        cursor.continue();
      } else {
        resolve(files);
      }
    };

    request.onerror = () => reject(request.error);
  });
};

const checkFilesRequest = async (app) => {
  if (!cacheDB) {
    throw new Error("DB not initialized");
  }

  const storeNames = Array.from(cacheDB.objectStoreNames);
  const allFiles = [];

  for (const storeName of storeNames) {
    const filesFromStore = await getAllFilesFromStore(cacheDB, storeName);
    allFiles.push(...filesFromStore);
  }

  // optional: remove duplicates across stores
  const uniqueFiles = [...new Set(allFiles)];

  const payload = {
    [app.project]: uniqueFiles,
  };

  const response = await fetch(`${app.serverUrl}/check-files`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error("Failed to check files on server");
  }

  const serverData = await response.json();

  // Get server file names from the project object
  const projectData = serverData[app.project] || {};
  const serverFileNames = new Set(Object.keys(projectData));

  // Remove files that exist in DB but not on server
  for (const storeName of storeNames) {
    const dbFiles = await getAllFilesFromStore(cacheDB, storeName);

    for (const fileName of dbFiles) {
      if (!serverFileNames.has(fileName)) {
        await removeFromDB(storeName, fileName, true);
      }
    }
  }

  return serverData;
};

export const isInDB = async (storeName, fileName, app) => {
  await ensureDBReady();

  if (!cacheDB) {
    // console.warn("isInDB called before DB initialization");
    return false;
  }

  try {
    const tx = cacheDB.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);

    const entry = await new Promise((resolve, reject) => {
      const request = store.get(fileName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    if (!entry) {
      // console.warn("No entry in IndexedDB:", fileName);
      return false;
    }

    // ✅ correct access
    const serverVersion = app?.fileVersions?.[fileName]?.version;

    // console.log(app?.fileVersions?.[fileName]?.version);

    if (serverVersion === undefined) {
      // console.warn("No server version for file:", fileName);
      return false;
    }

    return Number(entry.version) === Number(serverVersion);
  } catch (err) {
    console.error("IndexedDB error:", err);
    return false;
  }
};

export const getFromDB = async (storeName, fileName /*, version */) => {
  await ensureDBReady();

  if (!cacheDB) {
    throw new Error("DB not initialized");
  }

  const tx = cacheDB.transaction(storeName, "readonly");
  const store = tx.objectStore(storeName);

  try {
    const entry = await new Promise((resolve, reject) => {
      const request = store.get(fileName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    if (!entry) {
      throw new Error("Entry not found");
    }

    // if (version !== undefined && entry.version !== version) {
    //   throw new Error("Version mismatch");
    // }

    return entry.data;
  } catch (err) {
    console.error("IndexedDB getFromDB error:", err);
    throw err;
  }
};

// export const saveToDb = async (storeName, fileName, version, data) => {
//   await ensureDBReady();
//   return new Promise((resolve, reject) => {
//     if (!cacheDB) {
//       reject("DB not initialized");
//       return;
//     }

//     const tx = cacheDB.transaction(storeName, "readwrite");
//     const store = tx.objectStore(storeName);

//     const payload = {
//       version,
//       data,
//       savedAt: Date.now(),
//     };

//     const request = store.put(payload, fileName);

//     request.onsuccess = () => {
//       resolve(true);
//     };

//     request.onerror = () => {
//       reject(request.error);
//     };
//   });
// };

export const saveToDb = async (storeName, fileName, version, data) => {
  const t0 = performance.now();
  const payloadSize = data?.byteLength ?? data?.length ?? (data instanceof Blob ? data.size : "unknown");
  // console.log(`[IDB] saveToDb start: store=${storeName} file=${fileName} payloadSize=${payloadSize}`);

  await ensureDBReady();
  const tReady = performance.now();
  // console.log(`[IDB] ensureDBReady took ${(tReady - t0).toFixed(1)}ms`);

  return new Promise((resolve, reject) => {
    if (!cacheDB) {
      console.error(`[IDB] saveToDb: cacheDB not initialized for ${fileName}`);
      reject("DB not initialized");
      return;
    }

    let tx;
    try {
      tx = cacheDB.transaction(storeName, "readwrite");
    } catch (err) {
      console.error(`[IDB] failed to open transaction for store=${storeName}`, err);
      reject(err);
      return;
    }

    const tTxOpen = performance.now();
    // console.log(`[IDB] transaction opened for ${fileName} (+${(tTxOpen - tReady).toFixed(1)}ms)`);

    const store = tx.objectStore(storeName);

    const payload = {
      version,
      data,
      savedAt: Date.now(),
    };

    // console.log(`[IDB] calling store.put for ${fileName}...`);
    const tPutStart = performance.now();
    const request = store.put(payload, fileName);

    request.onsuccess = () => {
      // console.log(
      //   `[IDB] put() onsuccess for ${fileName} after ${(performance.now() - tPutStart).toFixed(1)}ms (request-level, tx may still be committing)`,
      // );
      resolve(true);
    };

    request.onerror = () => {
      console.error(`[IDB] put() onerror for ${fileName}:`, request.error);
      reject(request.error);
    };

    // These fire independently of request.onsuccess/resolve above —
    // watch for a gap between "put() onsuccess" and "tx complete" in the console.
    tx.oncomplete = () => {
      // console.log(
      //   `[IDB] transaction COMPLETE for ${fileName}, total tx time ${(performance.now() - tTxOpen).toFixed(1)}ms, total saveToDb time ${(performance.now() - t0).toFixed(1)}ms`,
      // );
    };

    tx.onerror = () => {
      console.error(`[IDB] transaction onerror for ${fileName}:`, tx.error);
    };

    tx.onabort = () => {
      console.warn(`[IDB] transaction ABORTED for ${fileName}:`, tx.error);
    };
  });
};

export const removeFromDB = async (storeName, fileName, isBypassCheck = false) => {
  // console.log("try to delete " + fileName + " from " + storeName);
  if (!isBypassCheck) await ensureDBReady();
  // console.log("db is ready");
  return new Promise((resolve, reject) => {
    if (!cacheDB) {
      reject("DB not initialized");
      return;
    }

    const tx = cacheDB.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const request = store.delete(fileName);

    request.onsuccess = () => {
      resolve(true);
    };

    request.onerror = () => {
      reject(request.error);
    };
  });
};
