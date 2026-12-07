const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");

let mainWindow;
let wikiRoot = "";

function isInsideRoot(candidate) {
  const resolved = path.resolve(candidate);
  return resolved === wikiRoot || resolved.startsWith(wikiRoot + path.sep);
}

function safePath(relativePath = "") {
  const candidate = path.resolve(wikiRoot, relativePath);
  if (!isInsideRoot(candidate)) {
    throw new Error("That path is outside the wiki folder.");
  }
  return candidate;
}

async function ensureWikiRoot() {
  if (!wikiRoot) {
    wikiRoot = path.join(app.getPath("documents"), "PersonalWiki");
  }
  await fs.mkdir(wikiRoot, { recursive: true });
}

async function readTree(directory = "") {
  const absolute = safePath(directory);
  const entries = await fs.readdir(absolute, { withFileTypes: true });
  const result = [];

  for (const entry of entries.sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name);
  })) {
    if (entry.name.startsWith(".")) continue;
    const relative = path.posix.join(directory.split(path.sep).join("/"), entry.name);
    if (entry.isDirectory()) {
      result.push({
        type: "folder",
        name: entry.name,
        path: relative,
        children: await readTree(relative)
      });
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".html")) {
      result.push({ type: "file", name: entry.name, path: relative });
    }
  }
  return result;
}

function validName(name) {
  const trimmed = String(name || "").trim();
  if (!trimmed || trimmed === "." || trimmed === ".." ||
      /[\\/<>:"|?*\x00-\x1f]/.test(trimmed)) {
    throw new Error("Please enter a valid name without slashes or special path characters.");
  }
  return trimmed;
}

ipcMain.handle("wiki:get-root", async () => {
  await ensureWikiRoot();
  return wikiRoot;
});

ipcMain.handle("wiki:choose-root", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Choose your wiki folder",
    properties: ["openDirectory", "createDirectory"]
  });
  if (result.canceled || !result.filePaths[0]) return null;
  wikiRoot = path.resolve(result.filePaths[0]);
  return wikiRoot;
});

ipcMain.handle("wiki:list", async () => {
  await ensureWikiRoot();
  return readTree();
});

ipcMain.handle("wiki:read", async (_event, relativePath) => {
  const absolute = safePath(relativePath);
  if (!absolute.toLowerCase().endsWith(".html")) throw new Error("Only HTML notes can be opened.");
  const stat = await fs.stat(absolute);
  if (!stat.isFile()) throw new Error("Note not found.");
  return {
    name: path.basename(absolute, ".html"),
    path: relativePath,
    content: await fs.readFile(absolute, "utf8")
  };
});

ipcMain.handle("wiki:save", async (_event, { relativePath, folderPath = "", title, content }) => {
  const safeTitle = validName(title);
  // Existing notes stay in their current folder; new notes use the selected folder.
  const folder = relativePath ? path.dirname(safePath(relativePath)) : safePath(folderPath);
  const target = path.join(folder, safeTitle + ".html");
  if (!isInsideRoot(target)) throw new Error("Invalid destination.");
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(target, String(content ?? ""), "utf8");
  return path.relative(wikiRoot, target).split(path.sep).join("/");
});

ipcMain.handle("wiki:create-folder", async (_event, { parentPath = "", name }) => {
  console.log("CREATE FOLDER THING")
  const safeName = validName(name);
  const target = path.join(safePath(parentPath), safeName);
  if (!isInsideRoot(target)) throw new Error("Invalid destination.");
  await fs.mkdir(target, { recursive: false });
  return path.relative(wikiRoot, target).split(path.sep).join("/");
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 850,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, "index.html"));
}

app.whenReady().then(async () => {
  await ensureWikiRoot();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("wiki:delete", async (_event, relativePath) => {
  if (!relativePath || !relativePath.trim()) {
    throw new Error("Cannot delete the wiki root directory.");
  }

  const absolute = safePath(relativePath);

  // Never allow deleting the root directory.
  if (absolute === path.resolve(wikiRoot)) {
    throw new Error("Cannot delete the wiki root directory.");
  }

  const stat = await fs.lstat(absolute);

  // Avoid following symbolic links.
  if (stat.isSymbolicLink()) {
    throw new Error("Cannot delete symbolic links.");
  }

  const realPath = await fs.realpath(absolute);
  const realRoot = await fs.realpath(wikiRoot);

  if (!realPath.startsWith(realRoot + path.sep)) {
    throw new Error("Invalid deletion path.");
  }

  if (stat.isDirectory()) {
    await fs.rm(realPath, {
      recursive: true,
      force: false
    });
  } else if (
    stat.isFile() &&
    absolute.toLowerCase().endsWith(".html")
  ) {
    await fs.unlink(absolute);
  } else {
    throw new Error("Only wiki folders and HTML notes can be deleted.");
  }

  return true;
});