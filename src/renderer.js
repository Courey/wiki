const $ = (id) => document.getElementById(id);

const state = {
  selectedFolder: "",
  currentFile: null,
  selectedItem: null,
  isDirty: false,
  expanded: new Set([""]),
  tree: []
};

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 2300);
}

function setDirty(dirty) {
  state.isDirty = dirty;
  $("save-note").disabled = !dirty || !$("editor-view").classList.contains("hidden");
  $("save-status").textContent = dirty ? "Unsaved changes" : "Saved";
  $("save-status").classList.toggle("dirty", dirty);
  $("save-note").disabled = !dirty;
}

function countWords() {
  const text = $("editor").innerText.trim();
  const count = text ? text.split(/\s+/).length : 0;
  $("word-count").textContent = `${count.toLocaleString()} words`;
}

function askBeforeDiscard() {
  return !state.isDirty || window.confirm("You have unsaved changes. Discard them?");
}

function renderTree(items, parent = "") {
  const fragment = document.createDocumentFragment();

  for (const item of items) {
    const row = document.createElement("div");
    row.className = `tree-row ${item.type}${state.selectedItem?.path === item.path ? " selected" : ""}`;
    row.style.paddingLeft = "7px";
    row.setAttribute("role", "treeitem");

    const caret = document.createElement("span");
    caret.className = "caret";
    caret.textContent = item.type === "folder" ? (state.expanded.has(item.path) ? "▾" : "▸") : "";
    const icon = document.createElement("span");
    icon.className = "tree-icon";
    icon.textContent = item.type === "folder" ? "▰" : "▤";
    const label = document.createElement("span");
    label.textContent = item.type === "file" ? item.name.replace(/\.html$/i, "") : item.name;
    label.title = item.name;

    row.append(caret, icon, label);
    row.addEventListener("click", async () => {
      if (item.type === "folder") {
        state.selectedFolder = item.path;
        state.selectedItem = {
          type: "folder",
          path: item.path,
          name: item.name
        };
        $("delete-item").disabled = false;
        if (state.expanded.has(item.path)) state.expanded.delete(item.path);
        else state.expanded.add(item.path);
        renderAllTree();
      } else {
        await openNote(item.path);
      }
    });
    fragment.append(row);

    if (item.type === "folder" && state.expanded.has(item.path)) {
      const children = document.createElement("div");
      children.className = "tree-children";
      children.append(renderTree(item.children || [], item.path));
      fragment.append(children);
    }
  }
  return fragment;
}

function renderAllTree() {
  const container = $("tree");
  container.replaceChildren();
  if (!state.tree.length) {
    const empty = document.createElement("div");
    empty.className = "tree-empty";
    empty.textContent = "No notes yet. Create a folder or note to get started.";
    container.append(empty);
  } else {
    container.append(renderTree(state.tree));
  }
}

async function refreshTree() {
  state.tree = await window.wiki.list();
  renderAllTree();
}

function showEditor(show) {
  $("welcome").classList.toggle("hidden", show);
  $("editor-view").classList.toggle("hidden", !show);
  $("save-note").disabled = !show || !state.isDirty;
}

function updateBreadcrumb(filePath) {
  $("breadcrumb").textContent = filePath ? `Your wiki  /  ${filePath}` : "Your wiki";
  $("note-location").textContent = filePath ? `Saved in ${filePath.split("/").slice(0, -1).join("/") || "Wiki root"}` :
    `New note · ${state.selectedFolder || "Wiki root"}`;
}

async function openNote(relativePath) {
  if (!askBeforeDiscard()) return;
  try {
    const note = await window.wiki.read(relativePath);
    state.currentFile = relativePath;
    state.selectedItem = {
      type: "file",
      path: relativePath,
      name: note.name
    };

    $("delete-item").disabled = false;
    $("note-title").value = note.name;
    $("editor").innerHTML = note.content;
    updateBreadcrumb(relativePath);
    setDirty(false);
    countWords();
    showEditor(true);
    await refreshTree();
  } catch (error) {
    toast(error.message);
  }
}

function newNote() {
  if (!askBeforeDiscard()) return;
  state.currentFile = null;
  $("note-title").value = "";
  $("editor").innerHTML = "";
  updateBreadcrumb("");
  setDirty(true);
  countWords();
  showEditor(true);
  $("note-title").focus();
  state.selectedItem = null;
  $("delete-item").disabled = true;
}

async function saveNote() {
  const title = $("note-title").value.trim();
  if (!title) {
    toast("Give your note a title first.");
    $("note-title").focus();
    return;
  }

  try {
    const relativePath = await window.wiki.save({
      relativePath: state.currentFile,
      folderPath: state.selectedFolder,
      title,
      content: $("editor").innerHTML
    });
    state.currentFile = relativePath;
    updateBreadcrumb(relativePath);
    setDirty(false);
    await refreshTree();
    toast("Note saved.");
  } catch (error) {
    toast(error.message);
  }
}

function confirmDeletion(item) {
  const dialog = $("delete-dialog");
  const message = $("delete-message");
  const form = $("delete-form");
  const cancel = $("cancel-delete");

  message.textContent =
    item.type === "folder"
      ? `Are you sure you want to permanently delete the folder "${item.name}" and ALL files and subfolders inside it? This cannot be undone.`
      : `Are you sure you want to permanently delete "${item.name}"? This cannot be undone.`;

  return new Promise((resolve) => {
    function cleanup() {
      form.removeEventListener("submit", onSubmit);
      cancel.removeEventListener("click", onCancel);
      dialog.removeEventListener("cancel", onCancel);
    }

    function finish(value) {
      cleanup();
      if (dialog.open) dialog.close();
      resolve(value);
    }

    function onSubmit(event) {
      event.preventDefault();
      finish(true);
    }

    function onCancel(event) {
      if (event) event.preventDefault();
      finish(false);
    }

    form.addEventListener("submit", onSubmit);
    cancel.addEventListener("click", onCancel);
    dialog.addEventListener("cancel", onCancel);

    dialog.showModal();
  });
}

async function deleteSelectedItem() {
  const item = state.selectedItem;

  if (!item) return;

  // Protect against accidentally discarding unsaved edits.
  if (!askBeforeDiscard()) return;

  // Require explicit confirmation.
  const confirmed = await confirmDeletion(item);

  if (!confirmed) return;

  try {
    await window.wiki.delete(item.path);

    const deletedPath = item.path;

    const isInsideDeletedFolder = (filePath) =>
      filePath === deletedPath ||
      filePath.startsWith(deletedPath + "/");

    // Clear the editor if the deleted item contained the open note.
    if (
      item.type === "file" ||
      (item.type === "folder" &&
        state.currentFile &&
        isInsideDeletedFolder(state.currentFile))
    ) {
      state.currentFile = null;
      $("note-title").value = "";
      $("editor").innerHTML = "";
      showEditor(false);
      setDirty(false);
    }

    // Reset folder selection if it was inside the deleted folder.
    if (
      item.type === "folder" &&
      isInsideDeletedFolder(state.selectedFolder)
    ) {
      state.selectedFolder = "";
    }

    state.selectedItem = null;
    $("delete-item").disabled = true;

    await refreshTree();

    toast(
      item.type === "folder"
        ? "Folder deleted."
        : "Note deleted."
    );

  } catch (error) {
    toast("Could not delete: " + error.message);
  }
}

async function newFolder() {
  const dialog = $("folder-dialog");
  const input = $("folder-name");

  input.value = "";

  dialog.showModal();
  input.focus();

  const name = await new Promise((resolve) => {
    const form = $("folder-form");
    const cancel = $("cancel-folder");

    function cleanup() {
      form.removeEventListener("submit", submit);
      cancel.removeEventListener("click", cancelDialog);
      dialog.removeEventListener("close", closed);
    }

    function finish(value) {
      cleanup();
      dialog.close();
      resolve(value);
    }

    function submit(event) {
      event.preventDefault();
      finish(input.value.trim());
    }

    function cancelDialog() {
      finish(null);
    }

    function closed() {
      cleanup();
      resolve(null);
    }

    form.addEventListener("submit", submit);
    cancel.addEventListener("click", cancelDialog);
    dialog.addEventListener("close", closed);
  });

  if (!name) return;

  try {
    const folderPath = await window.wiki.createFolder({
      parentPath: state.selectedFolder,
      name
    });

    state.selectedFolder = folderPath;
    state.expanded.add(folderPath);

    await refreshTree();

    toast("Folder created.");
  } catch (error) {
    toast(error.message);
  }
}

function exec(command, value = null) {
  $("editor").focus();
  document.execCommand(command, false, value);
  setDirty(true);
  countWords();
}

document.querySelectorAll("[data-command]").forEach((button) => {
  button.addEventListener("click", () => exec(button.dataset.command));
});

$("block-format").addEventListener("change", (event) => {
  exec("formatBlock", `<${event.target.value}>`);
  event.target.value = "p";
});

$("add-link").addEventListener("click", () => {
  const url = window.prompt("Enter the link URL (https://…):");
  if (url) exec("createLink", url);
});

$("editor").addEventListener("input", () => {
  setDirty(true);
  countWords();
});
$("note-title").addEventListener("input", () => setDirty(true));

$("save-note").addEventListener("click", saveNote);
$("new-note").addEventListener("click", newNote);
$("welcome-new-note").addEventListener("click", newNote);
$("new-folder").addEventListener("click", newFolder);
$("welcome-new-folder").addEventListener("click", newFolder);
$("refresh-tree").addEventListener("click", refreshTree);
$("delete-item").addEventListener(
  "click",
  deleteSelectedItem
);
$("choose-root").addEventListener("click", async () => {
  if (!askBeforeDiscard()) return;
  const root = await window.wiki.chooseRoot();
  if (!root) return;
  state.currentFile = null;
  state.selectedFolder = "";
  state.expanded = new Set([""]);
  showEditor(false);
  $("root-label").textContent = root;
  await refreshTree();
});

document.addEventListener("keydown", (event) => {
  const isSave = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s";
  if (isSave) {
    event.preventDefault();
    if (!$("editor-view").classList.contains("hidden")) saveNote();
  }
});

window.addEventListener("beforeunload", (event) => {
  if (state.isDirty) {
    event.preventDefault();
    event.returnValue = false;
  }
});

(async function init() {
  try {
    const root = await window.wiki.getRoot();
    $("root-label").textContent = root;
    await refreshTree();
  } catch (error) {
    toast(error.message);
  }
})();
