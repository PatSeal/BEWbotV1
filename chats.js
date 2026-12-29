// Keeps conversations in this browser with IndexedDB, which has room for images, sound and video.
// If the browser blocks it, chats still work but are gone after a reload.
(function () {
  "use strict";

  const opening = new Promise((resolve, reject) => {
    const request = indexedDB.open("bewbot", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("chats", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  opening.catch(() => {}); // each call below reports the problem itself

  async function run(mode, action) {
    const db = await opening;
    return new Promise((resolve, reject) => {
      const transaction = db.transaction("chats", mode);
      const request = action(transaction.objectStore("chats"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  }

  window.Chats = {
    all: () => run("readonly", (store) => store.getAll()),
    save: (chat) => run("readwrite", (store) => store.put(chat)),
    remove: (id) => run("readwrite", (store) => store.delete(id)),
  };
})();
