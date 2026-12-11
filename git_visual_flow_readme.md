# Git Visual Flow

A lightweight, local browser-based Git GUI designed to make daily Git workflows—staging, committing, pushing, pulling, branching, conflict resolution, and multi-account GitHub switching—clear, visual, and beginner-friendly.

---

## ✨ Key Features

### 1. Visual 3-Step Pipeline
* **Step 1 • Workspace (Working Tree & Staging):**
  * View modified, new (untracked), staged, and conflicted files with clear status badges.
  * Stage or unstage individual files or everything at once (`+ Stage All` / `− Unstage All`).
  * Built-in **Quick File Diff Preview** and a **Full-Screen Diff Viewer** with line-by-line additions/deletions and one-click staging.
  * Visual **Merge / Rebase Conflict Resolver** with buttons for **Keep Mine**, **Keep GitHub**, **I Fixed It Manually**, and **Abort Rebase / Merge**.
* **Step 2 • This PC (Local Repository):**
  * Inspect local commit history with `UNPUSHED` vs `ON GITHUB` tags.
  * Click **Inspect** on any commit to view metadata and per-file diffs, or **Checkout** to preview a snapshot.
  * Safe rollback tools: **Undo Commit (Keep Edits)** (`git reset --mixed HEAD~1`), **Drop Commit (Hard)** (`git reset --hard HEAD~1`), and **Force Push** (`--force-with-lease`).
* **Step 3 • GitHub Cloud (`Remote origin`):**
  * Connect or edit your `origin` repository URL directly or via saved presets.
  * Sync safely with **Fetch**, **Pull (Merge)**, and **Pull --rebase**.
  * View remote branch commit history side-by-side with your local commits.

### 2. Project & GitHub Account Presets
* **Project Folder Presets (`presets.json`):** Switch between multiple local repositories or paste any folder/file path inside a Git project to auto-detect the nearest `.git` root.
* **GitHub & Author Setup Presets (`github_presets.json`):** Save combinations of **GitHub Remote URL (`origin`)**, **Author Name**, **Author Email**, and **Global/Local scope** (e.g., switching between Personal and Organization accounts in one click).

### 3. Multi-Account GitHub Authentication Helper
* **Enable Multi-Account (Permanent):** Sets `git config --global credential.useHttpPath true` so Windows Credential Manager stores credentials separately per repository URL instead of overwriting accounts.
* **Open Git Login / Prompt & Test Connection:** Verify repository access and trigger a Windows Git authentication prompt when switching accounts.
* **Global Identity Override Cleanup:** Saving an author identity globally automatically clears lingering `--local` overrides so your new name and email apply immediately.

### 4. Fast-Access Branch Bar & Branch Manager
* Switch, create (with optional immediate push to `origin`), and delete local or remote branches directly from the top bar, or open **Merge & Advanced Branches** to merge branches cleanly.

---

## 📁 Project Structure

```text
git-visual-flow/
├── server.js            # Zero-dependency Node.js HTTP server & Git CLI bridge
├── index.html           # 3-column pipeline UI & setup/diff/branch modals
├── style.css            # Dark-mode responsive layout & diff syntax styling
├── app.js               # Frontend state rendering, presets, and action handlers
├── presets.json         # Auto-generated local repository folder presets
├── github_presets.json  # Auto-generated GitHub URL & author identity presets
└── README.md            # Project documentation
```

---

## 🚀 Getting Started

### Prerequisites
* **Node.js** (v16 or newer recommended)
* **Git** installed and available in your system `PATH`

### Running the App
1. Open a terminal in the project folder and start the local server:
   ```bash
   node server.js
   ```
2. Open your browser and navigate to:
   ```text
   http://localhost:3005
   ```
3. *(Optional)* To point to a specific repository on startup:
   ```bash
   REPO_PATH="C:/path/to/your/repo" node server.js
   ```

---

## 🛠️ Initial Repo & GitHub Setup

1. Click **Repo & GitHub Setup** in the top-right header.
2. **Step A:** Click **Initialize Git (`git init -b main`)** if your project folder is not a Git repository yet.
3. **Step B:** Paste your GitHub HTTPS or SSH URL and click **Save GitHub Link**.
4. **Step C:** Enter your **Author Name** and **Email**, choose whether to save globally or locally, and click **Save Name & Email**.
5. **Step D:** Click **Enable Multi-Account (Permanent)** if you use multiple GitHub accounts on the same PC, then click **Test GitHub Connection** to confirm repository access.
6. *(Optional)* Enter a preset name at the top of the modal and click **★ Save Current Setup as Preset** for one-click reuse later.

---

## 💡 Tips & Troubleshooting

* **Restarting after updates:** If you update `server.js`, stop the running Node process (`Ctrl + C` or via your tray launcher) and run `node server.js` again so new API routes take effect.
* **Repository not found / Permission denied:** Ensure the repository exists on GitHub, your account has been added as a collaborator/organization member, and click **Refresh / Reset GitHub Login** in **Step D** if cached credentials belong to a different account.
* **Keyboard Shortcuts:**
  * `Enter` in the Project path bar or Quick New Branch bar submits immediately.
  * `Ctrl + Enter` (or `Cmd + Enter`) in the commit message input commits staged files.
  * `Esc` closes any open modal.