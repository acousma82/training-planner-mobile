import { allWorkouts, editWorkouts } from "./storage.js"
import { labels } from "./labels.js"

const root = document.querySelector("#view")
const notice = document.querySelector("#notice")
const offlineState = document.querySelector("#offline-state")
const fileInput = document.querySelector("#pack-file")
const languageButtons = document.querySelectorAll("[data-language]")
const maxFileSize = 1024 * 1024
let workouts = []
let pending = 0
let storageFailed = false
let offlineStatus = "loading"
let language = localStorage.getItem("strength-language") || (navigator.language.startsWith("de") ? "de" : "en")
if (!labels[language]) language = "en"

const t = () => labels[language]
const setNotice = key => { notice.textContent = t()[key] }
const currentWorkout = () => workouts.find(workout => `#${workout.id}` === location.hash)

function node(tag, value, className) {
  const element = document.createElement(tag)
  if (value) element.textContent = value
  if (className) element.className = className
  return element
}

function action(text, handler, className) {
  const button = node("button", text, className)
  button.type = "button"
  button.addEventListener("click", handler)
  return button
}

function dateLabel(date) {
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"))
}

function render() {
  document.documentElement.lang = language
  document.title = t().title
  offlineState.textContent = t()[offlineStatus]
  for (const button of languageButtons) button.setAttribute("aria-pressed", String(button.dataset.language === language))
  const workout = currentWorkout()
  root.replaceChildren(...(workout ? workoutView(workout) : listView()))
}

function listView() {
  const list = node("ul", null, "workouts")
  for (const workout of workouts) {
    const link = node("a", null, "session-link")
    link.href = `#${workout.id}`
    link.append(node("strong", workout.title), node("span",
      [dateLabel(workout.date), (workout.completed || workout.finish) && t().completed].filter(Boolean).join(" · "), "meta"))
    const item = node("li")
    item.append(link)
    list.append(item)
  }
  return [
    node("h1", t().title),
    action(t().add, () => fileInput.click(), "primary"),
    workouts.length ? list : node("p", t().empty, "meta")
  ]
}

function workoutView(workout) {
  const back = node("a", t().back)
  back.href = "#"
  const title = node("h1", workout.title)
  const meta = node("p", [dateLabel(workout.date), (workout.completed || workout.finish) && t().completed].filter(Boolean).join(" · "), "meta")

  const form = node("form")
  form.addEventListener("submit", event => event.preventDefault())
  for (const exercise of workout.exercises) form.append(exerciseView(workout, exercise))

  const actions = node("div", null, "actions details-actions")
  if (!workout.completed) {
    actions.append(action(workout.finish ? t().reopen : t().finish, async () => {
      if (!form.reportValidity()) return
      if (await persist(workout.id, stored => { stored.finish = !stored.finish; return stored })) render()
    }))
  }
  const exportButton = action(t().export, () => {
    const latest = currentWorkout()
    if (!pending && !storageFailed && form.reportValidity()) exportResults(latest)
  }, "primary")
  exportButton.disabled = pending > 0 || storageFailed
  exportButton.dataset.export = ""
  actions.append(exportButton, action(t().remove, async () => {
    if (pending || !confirm(t().confirmRemove)) return
    if (await persist(workout.id, () => null)) location.hash = ""
  }))
  return [back, title, meta, form, actions]
}

function exerciseView(workout, exercise) {
  const section = node("section", null, "exercise")
  section.append(node("h2", exercise.name), node("p", exercise.target, "target"))
  const loadKey = exercise.sets[0].id
  const basis = exercise.weight_basis || workout.loads?.[loadKey]
  const weighted = Boolean(basis)
  let loadSelect
  if (!exercise.weight_basis) {
    const label = node("label", t().load, "load-choice")
    loadSelect = node("select")
    for (const [value, text] of Object.entries({ "": t().bodyweight, ...t().weight })) {
      const option = node("option", text)
      option.value = value
      loadSelect.append(option)
    }
    loadSelect.value = basis || ""
    const hasWeights = record => exercise.sets.some(set => record.edits[set.id]?.weight_kg != null)
    loadSelect.disabled = hasWeights(workout)
    loadSelect.addEventListener("change", async () => {
      const chosen = loadSelect.value
      if (await persist(workout.id, stored => {
        if (!hasWeights(stored)) {
          stored.loads ||= {}
          stored.loads[loadKey] = chosen
        }
        return stored
      })) render()
    })
    label.append(loadSelect)
    section.append(label)
  }
  const grid = node("div", null, weighted ? "sets" : "sets bodyweight")
  const amountLabel = (exercise.timed ? t().seconds : t().reps) + (exercise.per_side ? ` (${t().side})` : "")
  for (const text of ["", amountLabel, ...(weighted ? [t().weight[basis]] : []), t().done]) {
    grid.append(node("div", text))
  }

  for (const set of exercise.sets) {
    const edited = workout.edits[set.id] || set
    const amount = numberInput(`${set.label} · ${amountLabel}`, edited.value, 1, exercise.timed ? 86400 : 1000, 1)
    const weight = weighted ? numberInput(`${set.label} · ${t().weight[basis]}`, edited.weight_kg, 0, 2000, 0.01) : null
    const done = node("input")
    done.type = "checkbox"
    done.checked = edited.done
    done.setAttribute("aria-label", `${set.label} · ${t().done}`)
    const check = node("label", null, "check")
    check.append(done)

    const save = event => {
      if (!amount.validity.valid || (weight && !weight.validity.valid)) {
        if (event.target === done) done.checked = false
        setNotice("invalidSet")
        return
      }
      const value = amount.value === "" ? null : Number(amount.value)
      const weightValue = !weight || weight.value === "" ? null : String(Number(weight.value))
      if (done.checked && (value === null || (weight && weightValue === null))) {
        done.checked = false
        if (event.target === done) {
          setNotice("invalidSet")
          return
        }
      }
      const values = { value, weight_kg: weightValue, done: done.checked }
      if (!exercise.weight_basis && weightValue !== null) values.weight_basis = basis
      persist(workout.id, stored => {
        if (sameResult(values, set)) delete stored.edits[set.id]
        else stored.edits[set.id] = values
        return stored
      }).then(() => {
        if (loadSelect) {
          loadSelect.disabled = exercise.sets.some(row => currentWorkout()?.edits[row.id]?.weight_kg != null)
        }
      })
    }
    amount.addEventListener("input", save)
    weight?.addEventListener("input", save)
    done.addEventListener("change", save)
    grid.append(node("div", set.label), amount, ...(weight ? [weight] : []), check)
  }
  section.append(grid)
  return section
}

function numberInput(label, value, min, max, step) {
  const input = node("input")
  input.type = "number"
  input.min = min
  input.max = max
  input.step = step
  input.inputMode = step === 1 ? "numeric" : "decimal"
  input.value = value ?? ""
  input.setAttribute("aria-label", label)
  return input
}

function sameResult(a, b) {
  const weight = result => result.weight_kg === null ? null : Number(result.weight_kg)
  return a.value === b.value && weight(a) === weight(b) && a.done === b.done
}

function updateExportButton() {
  const button = root.querySelector("[data-export]")
  if (button) button.disabled = pending > 0 || storageFailed
}

async function persist(id, update) {
  pending++
  updateExportButton()
  setNotice("pending")
  try {
    const [saved] = await editWorkouts([id], (_, previous) => {
      if (!previous) throw new Error("Workout removed")
      return update(previous)
    })
    workouts = workouts.flatMap(workout => workout.id === id ? (saved ? [saved] : []) : [workout])
    if (!storageFailed) setNotice("saved")
    return true
  } catch {
    storageFailed = true
    setNotice("storageError")
    return false
  } finally {
    pending--
    updateExportButton()
  }
}

function validPack(pack) {
  return pack?.kind === "training-planner-workouts" && pack.version === 1 &&
    Array.isArray(pack.workouts) && pack.workouts.length > 0 && pack.workouts.length <= 20 &&
    new Set(pack.workouts.map(workout => workout?.id)).size === pack.workouts.length &&
    pack.workouts.every(workout => typeof workout?.id === "string" && /^[a-z0-9-]+$/.test(workout.id) &&
      typeof workout.title === "string" && /^\d{4}-\d{2}-\d{2}$/.test(workout.date) && Number.isFinite(Date.parse(workout.date)) &&
      typeof workout.completed === "boolean" && typeof workout.snapshot === "string" &&
      Array.isArray(workout.exercises) && workout.exercises.length > 0 &&
      workout.exercises.every(exercise => typeof exercise?.name === "string" && typeof exercise.target === "string" &&
        typeof exercise.timed === "boolean" && typeof exercise.per_side === "boolean" &&
        (exercise.weight_basis === null || Object.hasOwn(t().weight, exercise.weight_basis)) &&
        Array.isArray(exercise.sets) && exercise.sets.length > 0 &&
        exercise.sets.every(set => typeof set?.id === "string" && typeof set.label === "string" &&
          (set.value === null || Number.isInteger(set.value)) && typeof set.done === "boolean" &&
          (set.weight_kg === null || typeof set.weight_kg === "string"))))
}

async function importPack(file) {
  let pack
  try {
    if (file.size > maxFileSize) throw new Error("File too large")
    pack = JSON.parse(await file.text())
    if (!validPack(pack)) throw new Error("Invalid pack")
  } catch {
    setNotice("invalid")
    return
  }

  try {
    const records = new Map(pack.workouts.map(workout => [workout.id, workout]))
    let kept = false
    await editWorkouts(records.keys(), (id, stored) => {
      if (stored?.finish || Object.keys(stored?.edits || {}).length || Object.values(stored?.loads || {}).some(Boolean)) {
        kept = true
        return stored
      }
      return { ...records.get(id), edits: {}, finish: false }
    })
    await refresh()
    setNotice(kept ? "kept" : "imported")
  } catch {
    setNotice("storageError")
  }
}

async function exportResults(workout) {
  const missingWeights = workout.exercises.some(exercise => {
    if (exercise.weight_basis || !exercise.sets.some(set => workout.edits[set.id]?.weight_basis)) return false
    return exercise.sets.some(set => {
      const result = workout.edits[set.id] || set
      return result.done && result.weight_kg === null
    })
  })
  if (missingWeights) {
    setNotice("weightNeeded")
    return
  }
  const data = { kind: "training-planner-results", version: 1, workouts: [
    { id: workout.id, snapshot: workout.snapshot, finish: workout.finish, sets: workout.edits }
  ] }
  const file = new File([JSON.stringify(data)], `strength-results-${workout.date}-${workout.id.slice(-8)}.json`, { type: "application/json" })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      setNotice("exported")
      return
    } catch (error) {
      if (error.name === "AbortError") return
    }
  }
  const url = URL.createObjectURL(file)
  const link = node("a")
  link.href = url
  link.download = file.name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  setNotice("exported")
}

async function refresh() {
  workouts = (await allWorkouts()).sort((a, b) => a.date.localeCompare(b.date))
  render()
}

fileInput.addEventListener("change", event => {
  const [file] = event.target.files
  event.target.value = ""
  if (file) importPack(file)
})
for (const button of languageButtons) {
  button.addEventListener("click", () => {
    language = button.dataset.language
    localStorage.setItem("strength-language", language)
    render()
  })
}
window.addEventListener("hashchange", () => refresh().catch(() => setNotice("storageError")))

async function prepareOffline() {
  try {
    await navigator.serviceWorker.register("./sw.js")
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }))
    }
    offlineStatus = "ready"
  } catch {
    offlineStatus = "unavailable"
  }
  offlineState.textContent = t()[offlineStatus]
}

refresh().catch(() => setNotice("storageError"))
prepareOffline()
