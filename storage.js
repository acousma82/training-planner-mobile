// IndexedDB stores workouts on this device. No workouts cross the network.
const database = new Promise((resolve, reject) => {
  const request = indexedDB.open(`offline-strength:${new URL("./", location.href).pathname}`, 1)
  request.onupgradeneeded = () => request.result.createObjectStore("workouts", { keyPath: "id" })
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
  request.onblocked = () => reject(new Error("Database blocked"))
})

export async function allWorkouts() {
  const db = await database
  return new Promise((resolve, reject) => {
    const request = db.transaction("workouts").objectStore("workouts").getAll()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// Reads and edits records inside one transaction, including reimports from files.
export async function editWorkouts(ids, update) {
  const db = await database
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("workouts", "readwrite")
    const store = transaction.objectStore("workouts")
    const results = []
    transaction.oncomplete = () => resolve(results)
    transaction.onabort = () => reject(transaction.error)
    for (const id of ids) {
      const request = store.get(id)
      request.onsuccess = () => {
        try {
          const value = update(id, request.result)
          if (value) store.put(value)
          else store.delete(id)
          results.push(value)
        } catch (error) {
          reject(error)
          transaction.abort()
        }
      }
    }
  })
}
