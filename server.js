const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const PORT = 3005;
const PRESETS_FILE = path.join(__dirname, 'presets.json');
const DEFAULT_PRESET_PATH =
	'C:/Users/Calvin/Downloads/Timedoor_Intern/Sourcecode Timedoor/NewDevelopmentTeamspace';

function normalizeSlash(p) {
	return String(p || '').replace(/\\/g, '/').trim();
}

function findNearestGitRoot(startDir) {
	let dir = startDir;
	while (dir) {
		if (fs.existsSync(path.join(dir, '.git'))) {
			return dir;
		}
		const parent = path.dirname(dir);
		if (!parent || parent === dir) break;
		dir = parent;
	}
	return startDir;
}

function resolveTargetRepoPath(inputPath, fallbackBase) {
	let raw = String(inputPath || '').trim().replace(/^["']|["']$/g, '');
	if (!raw) return null;

	if (!path.isAbsolute(raw) && fallbackBase) {
		raw = path.resolve(fallbackBase, raw);
	} else {
		raw = path.resolve(raw);
	}

	if (!fs.existsSync(raw)) {
		return { error: `Path does not exist: ${normalizeSlash(raw)}` };
	}

	const stat = fs.statSync(raw);
	const baseDir = stat.isDirectory() ? raw : path.dirname(raw);
	const gitRoot = findNearestGitRoot(baseDir);

	return {
		resolvedPath: normalizeSlash(gitRoot),
		pickedFile: stat.isFile() ? normalizeSlash(raw) : null
	};
}

function loadPresets() {
	try {
		if (fs.existsSync(PRESETS_FILE)) {
			const parsed = JSON.parse(fs.readFileSync(PRESETS_FILE, 'utf8'));
			if (Array.isArray(parsed) && parsed.length > 0) {
				return parsed.map((p) => ({
					name: p.name || path.basename(p.path) || 'Preset',
					path: normalizeSlash(p.path)
				}));
			}
		}
	} catch (_) { }

	const initial = [
		{
			name: 'NewDevelopmentTeamspace',
			path: normalizeSlash(DEFAULT_PRESET_PATH)
		}
	];
	savePresets(initial);
	return initial;
}

function savePresets(presets) {
	fs.writeFileSync(PRESETS_FILE, JSON.stringify(presets, null, 2), 'utf8');
}

let presets = loadPresets();
let activeRepoPath = normalizeSlash(
	process.env.REPO_PATH ||
	(presets[0] && presets[0].path) ||
	DEFAULT_PRESET_PATH
);

function translateGitError(rawOutput = '') {
	const msg = String(rawOutput || '');
	if (!msg) return '';

	if (/not a git repository/i.test(msg)) {
		return 'This folder is not a Git repository yet. Click "Initialize Git Here" above to start tracking it.';
	}
	if (/Author identity unknown|Please tell me who you are/i.test(msg)) {
		return 'Git does not know your Name and Email yet. Click "Repo & GitHub Setup" at the top to enter your Git Name & Email.';
	}
	if (/non-fast-forward|fetch first|Updates were rejected/i.test(msg)) {
		return 'GitHub has newer commits that you do not have yet. Click "Pull from origin" or "Pull --rebase" first, then try pushing again.';
	}
	if (/Please commit your changes or stash them|Your local changes to the following files would be overwritten/i.test(msg)) {
		return 'You have unfinished local edits that would be overwritten. Commit them first or reset/discard them before pulling or switching branches.';
	}
	if (/CONFLICT|Automatic merge failed|fix conflicts/i.test(msg)) {
		return 'Merge conflict! Both you and GitHub edited the same lines. Use the conflict box in Step 1 to pick Mine, GitHub, or fix the file manually.';
	}
	if (/Authentication failed|could not read Username|Permission denied/i.test(msg)) {
		return 'GitHub login/permission failed. Check your GitHub credentials or SSH key on this PC.';
	}
	if (/Could not resolve host|unable to access|Repository not found/i.test(msg)) {
		return 'Cannot reach that GitHub repository. Double-check the GitHub link (origin URL) and your internet connection.';
	}
	if (/no tracking information|has no upstream branch/i.test(msg)) {
		return 'This branch is not on GitHub yet. Click "Push All to origin" in Step 2 first so GitHub knows about this branch.';
	}
	if (/already exists/i.test(msg) && /branch/i.test(msg)) {
		return 'A branch with that name already exists. Choose a different branch name.';
	}
	if (/Cannot delete branch .* checked out/i.test(msg)) {
		return 'You cannot delete the branch you are currently on. Switch to another branch first.';
	}
	if (/is not fully merged/i.test(msg)) {
		return 'That branch still has unmerged commits. Merge it first or use Force Delete if you are sure.';
	}
	return '';
}

function runGit(cmd, cwd = activeRepoPath) {
	return new Promise((resolve) => {
		exec(
			cmd,
			{ cwd, maxBuffer: 1024 * 1024 * 8, windowsHide: true },
			(error, stdout, stderr) => {
				const exactStdout = String(stdout || '').replace(/\r\n/g, '\n');
				const out = exactStdout.trim();
				const err = String(stderr || '').replace(/\r\n/g, '\n').trim();
				const combined = [out, err].filter(Boolean).join('\n');
				const friendlyError = error ? translateGitError(combined) : '';
				resolve({
					ok: !error,
					cmd,
					exactStdout,
					rawStdout: out,
					output: combined || (error ? error.message : 'Done'),
					friendlyError
				});
			}
		);
	});
}

function cleanPorcelainPath(raw) {
	let p = String(raw || '').trim();
	if (p.includes(' -> ')) p = p.split(' -> ').pop().trim();
	if (p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1);
	return p;
}

function sanitizeBranchName(name) {
	return String(name || '')
		.trim()
		.replace(/[^a-zA-Z0-9._\-/]/g, '');
}

function sanitizeFilePath(filePath) {
	const cleaned = cleanPorcelainPath(filePath).replace(/"/g, '');
	if (!cleaned || cleaned.includes('..')) return '';
	return cleaned;
}

function sanitizeRemoteUrl(rawUrl) {
	const cleaned = String(rawUrl || '').trim();
	if (!cleaned || /["'`;&|<>]/.test(cleaned)) return '';
	return cleaned;
}

async function getRepoState() {
	if (!activeRepoPath || !fs.existsSync(activeRepoPath)) {
		return {
			ok: false,
			activeRepoPath,
			presets,
			error: `Folder not found: ${activeRepoPath}`
		};
	}

	const checkGit = await runGit('git rev-parse --is-inside-work-tree');
	if (!checkGit.ok || checkGit.rawStdout !== 'true') {
		return {
			ok: false,
			isGitRepo: false,
			activeRepoPath,
			presets,
			error: 'Selected folder does not have a .git repository yet.'
		};
	}

	const userNameRes = await runGit('git config user.name');
	const userEmailRes = await runGit('git config user.email');
	const gitUserName = userNameRes.ok ? userNameRes.rawStdout : '';
	const gitUserEmail = userEmailRes.ok ? userEmailRes.rawStdout : '';

	const branchRes = await runGit('git rev-parse --abbrev-ref HEAD');
	let currentBranch = branchRes.ok ? branchRes.rawStdout : 'main';
	let isDetached = false;
	if (currentBranch === 'HEAD') {
		isDetached = true;
		const shortHash = await runGit('git rev-parse --short HEAD');
		currentBranch = `detached (${shortHash.rawStdout || 'HEAD'})`;
	}

	const branchesRes = await runGit(
		'git for-each-ref --format="%(refname:short)" refs/heads/'
	);
	const localBranches = branchesRes.ok && branchesRes.rawStdout
		? branchesRes.rawStdout.split('\n').map((b) => b.trim()).filter(Boolean)
		: [];

	const remoteBranchesRes = await runGit(
		'git for-each-ref --format="%(refname:short)" refs/remotes/origin/'
	);
	const remoteBranches = remoteBranchesRes.ok && remoteBranchesRes.rawStdout
		? remoteBranchesRes.rawStdout
			.split('\n')
			.map((b) => b.trim().replace(/^origin\//, ''))
			.filter((b) => b && b !== 'HEAD')
		: [];

	const localSet = new Set(localBranches);
	const remoteSet = new Set(remoteBranches);
	const allBranchNames = Array.from(new Set([...localBranches, ...remoteBranches]));
	const allBranches = allBranchNames.map((name) => ({
		name,
		isLocal: localSet.has(name),
		isRemote: remoteSet.has(name),
		isCurrent: !isDetached && name === currentBranch
	}));

	const remoteUrlRes = await runGit('git remote get-url origin');
	const hasOrigin = remoteUrlRes.ok && Boolean(remoteUrlRes.rawStdout);
	const originUrl = hasOrigin ? remoteUrlRes.rawStdout : '';

	let aheadCount = 0;
	let behindCount = 0;
	let hasUpstream = false;
	if (!isDetached && hasOrigin) {
		const lrRes = await runGit(
			`git rev-list --left-right --count origin/${currentBranch}...HEAD`
		);
		if (lrRes.ok && lrRes.rawStdout) {
			hasUpstream = true;
			const parts = lrRes.rawStdout.split(/\s+/);
			behindCount = parseInt(parts[0], 10) || 0;
			aheadCount = parseInt(parts[1], 10) || 0;
		}
	}

	const conflictRes = await runGit('git diff --name-only --diff-filter=U');
	const conflictedFiles = conflictRes.ok && conflictRes.rawStdout
		? conflictRes.rawStdout.split('\n').map((f) => cleanPorcelainPath(f)).filter(Boolean)
		: [];
	const conflictSet = new Set(conflictedFiles);

	const gitDirRes = await runGit('git rev-parse --git-dir');
	const gitDir = gitDirRes.ok
		? path.resolve(activeRepoPath, gitDirRes.rawStdout)
		: path.join(activeRepoPath, '.git');
	const mergeInProgress = fs.existsSync(path.join(gitDir, 'MERGE_HEAD'));
	const rebaseInProgress =
		fs.existsSync(path.join(gitDir, 'rebase-merge')) ||
		fs.existsSync(path.join(gitDir, 'rebase-apply'));

	const statusRes = await runGit('git status --porcelain');
	const files = [];
	if (statusRes.ok && statusRes.exactStdout) {
		for (const line of statusRes.exactStdout.split('\n')) {
			if (!line || line.length < 4) continue;
			const x = line[0];
			const y = line[1];
			const filePath = cleanPorcelainPath(line.slice(3));
			const isConflicted =
				conflictSet.has(filePath) ||
				x === 'U' ||
				y === 'U' ||
				(x === 'A' && y === 'A') ||
				(x === 'D' && y === 'D');
			const isUntracked = x === '?' && y === '?';
			const isStaged = !isUntracked && !isConflicted && x !== ' ';
			const isUnstaged = !isUntracked && !isConflicted && y !== ' ';

			files.push({
				path: filePath,
				code: `${x}${y}`,
				isConflicted,
				isUntracked,
				isStaged,
				isUnstaged
			});
		}
	}

	const localLogRes = await runGit(
		'git log -n 15 --pretty=format:"%h||%s||%an||%ar||%D"'
	);
	let unpushedHashes = new Set();
	if (!isDetached && hasUpstream) {
		const unpushedRes = await runGit(
			`git log origin/${currentBranch}..HEAD --pretty=format:"%h"`
		);
		if (unpushedRes.ok && unpushedRes.rawStdout) {
			unpushedHashes = new Set(unpushedRes.rawStdout.split('\n').filter(Boolean));
		}
	} else if (!isDetached && !hasUpstream) {
		const allLocalRes = await runGit('git log -n 15 --pretty=format:"%h"');
		if (allLocalRes.ok && allLocalRes.rawStdout) {
			unpushedHashes = new Set(allLocalRes.rawStdout.split('\n').filter(Boolean));
		}
	}

	const localCommits =
		localLogRes.ok && localLogRes.rawStdout
			? localLogRes.rawStdout.split('\n').map((row, idx) => {
				const [hash, subject, author, date, refs] = row.split('||');
				return {
					hash,
					subject,
					author,
					date,
					refs: refs || '',
					isHead: idx === 0,
					isUnpushed: unpushedHashes.has(hash)
				};
			})
			: [];

	const targetRemoteRef =
		!isDetached && remoteBranches.includes(currentBranch)
			? `origin/${currentBranch}`
			: 'origin/HEAD';
	const remoteLogRes = await runGit(
		`git log ${targetRemoteRef} -n 15 --pretty=format:"%h||%s||%an||%ar"`
	);
	const remoteCommits =
		remoteLogRes.ok && remoteLogRes.rawStdout
			? remoteLogRes.rawStdout.split('\n').map((row) => {
				const [hash, subject, author, date] = row.split('||');
				return { hash, subject, author, date };
			})
			: [];

	return {
		ok: true,
		isGitRepo: true,
		activeRepoPath,
		presets,
		gitUserName,
		gitUserEmail,
		currentBranch,
		isDetached,
		localBranches,
		remoteBranches,
		allBranches,
		hasOrigin,
		originUrl,
		hasUpstream,
		aheadCount,
		behindCount,
		conflictedFiles,
		mergeInProgress,
		rebaseInProgress,
		files,
		localCommits,
		remoteCommits
	};
}

function sendJson(res, statusCode, payload) {
	res.writeHead(statusCode, {
		'Content-Type': 'application/json; charset=utf-8',
		'Cache-Control': 'no-store'
	});
	res.end(JSON.stringify(payload));
}

function parseBody(req) {
	return new Promise((resolve) => {
		let body = '';
		req.on('data', (chunk) => {
			body += chunk.toString();
		});
		req.on('end', () => {
			try {
				resolve(body ? JSON.parse(body) : {});
			} catch (_) {
				resolve({});
			}
		});
	});
}

const server = http.createServer(async (req, res) => {
	const url = new URL(req.url, `http://localhost:${PORT}`);

	if (req.method === 'GET' && url.pathname === '/') {
		const htmlPath = path.join(__dirname, 'index.html');
		fs.readFile(htmlPath, 'utf8', (err, html) => {
			if (err) {
				res.writeHead(500, { 'Content-Type': 'text/plain' });
				return res.end('Could not load index.html');
			}
			res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
			res.end(html);
		});
		return;
	}

	if (req.method === 'GET' && url.pathname === '/api/state') {
		const state = await getRepoState();
		return sendJson(res, 200, state);
	}

	if (req.method === 'POST' && url.pathname === '/api/repo/select') {
		const { repoPath, savePreset, presetName } = await parseBody(req);
		const resolved = resolveTargetRepoPath(repoPath, activeRepoPath);
		if (!resolved || resolved.error) {
			return sendJson(res, 400, {
				ok: false,
				output: (resolved && resolved.error) || 'Invalid folder or file path.'
			});
		}

		activeRepoPath = resolved.resolvedPath;

		if (savePreset) {
			const label =
				String(presetName || '').trim() ||
				path.basename(activeRepoPath) ||
				activeRepoPath;
			const existingIdx = presets.findIndex(
				(p) => p.path.toLowerCase() === activeRepoPath.toLowerCase()
			);
			if (existingIdx >= 0) {
				presets[existingIdx].name = label;
				presets[existingIdx].path = activeRepoPath;
			} else {
				presets.push({ name: label, path: activeRepoPath });
			}
			savePresets(presets);
		}

		const state = await getRepoState();
		return sendJson(res, 200, {
			ok: true,
			pickedFile: resolved.pickedFile,
			state
		});
	}

	if (req.method === 'POST' && url.pathname === '/api/diff') {
		const { filePath, staged } = await parseBody(req);
		const safeFile = sanitizeFilePath(filePath);
		if (!safeFile) {
			return sendJson(res, 400, { ok: false, output: 'Invalid file path' });
		}

		const absFile = path.join(activeRepoPath, safeFile);
		const statusCheck = await runGit(`git status --porcelain -- "${safeFile}"`);
		if (statusCheck.exactStdout.startsWith('??') && fs.existsSync(absFile)) {
			const content = fs.readFileSync(absFile, 'utf8');
			return sendJson(res, 200, {
				ok: true,
				filePath: safeFile,
				diff: content
					.split('\n')
					.map((l) => `+ ${l}`)
					.join('\n')
			});
		}

		const diffCmd = staged
			? `git diff --cached -- "${safeFile}"`
			: `git diff -- "${safeFile}"`;
		let diffRes = await runGit(diffCmd);
		if (!diffRes.rawStdout) {
			diffRes = await runGit(`git diff HEAD -- "${safeFile}"`);
		}
		return sendJson(res, 200, {
			ok: true,
			filePath: safeFile,
			diff: diffRes.rawStdout || '(No textual diff available)'
		});
	}

	if (req.method === 'POST' && url.pathname === '/api/commit-detail') {
		const { hash } = await parseBody(req);
		const safeHash = String(hash || '').replace(/[^a-zA-Z0-9._\-/]/g, '');
		if (!safeHash) {
			return sendJson(res, 400, { ok: false, output: 'Invalid commit hash' });
		}

		const metaRes = await runGit(
			`git show -s --format="Commit: %H%nAuthor: %an <%ae>%nDate:   %ad%nRefs:   %D%n%n%B" ${safeHash}`
		);
		const filesRes = await runGit(
			`git show --name-status --pretty=format:"" ${safeHash}`
		);
		const fullDiffRes = await runGit(`git show --pretty=format:"" ${safeHash}`);

		const changedFiles = (filesRes.rawStdout || '')
			.split('\n')
			.map((l) => l.trim())
			.filter(Boolean)
			.map((line) => {
				const [status, ...rest] = line.split(/\s+/);
				return { status, path: rest.join(' ') };
			});

		const perFileDiffs = {};
		const rawDiff = fullDiffRes.rawStdout || '';
		const chunks = rawDiff.split(/^diff --git /m).filter(Boolean);
		for (const chunk of chunks) {
			const firstLine = chunk.split('\n')[0] || '';
			const match = firstLine.match(/a\/(.+?)\s+b\/(.+)/);
			const fname = match ? match[2] : firstLine;
			perFileDiffs[fname] = `diff --git ${chunk}`;
		}

		return sendJson(res, 200, {
			ok: true,
			hash: safeHash,
			metadata: metaRes.rawStdout || '',
			changedFiles,
			perFileDiffs,
			fullDiff: rawDiff || '(Empty commit diff)'
		});
	}

	if (req.method === 'POST' && url.pathname === '/api/action') {
		const { action, message, target, options } = await parseBody(req);
		const opts = options || {};
		let result = { ok: false, cmd: action, output: 'Unknown action' };

		if (action === 'init-repo') {
			if (!activeRepoPath || !fs.existsSync(activeRepoPath)) {
				result = { ok: false, cmd: 'git init', output: 'Active folder does not exist.' };
			} else if (fs.existsSync(path.join(activeRepoPath, '.git'))) {
				result = { ok: true, cmd: 'git init', output: 'Repository already initialized.' };
			} else {
				result = await runGit('git init -b main');
				if (!result.ok) {
					result = await runGit('git init && git checkout -b main');
				}
			}
		} else if (action === 'set-origin') {
			const safeUrl = sanitizeRemoteUrl(target);
			if (!safeUrl) {
				result = {
					ok: false,
					cmd: 'git remote',
					output: 'Please paste a valid GitHub repository URL (HTTPS or SSH).',
					friendlyError: 'Paste a valid GitHub repo link first (e.g. https://github.com/username/repo.git).'
				};
			} else {
				const checkOrigin = await runGit('git remote get-url origin');
				if (checkOrigin.ok) {
					result = await runGit(`git remote set-url origin "${safeUrl}"`);
				} else {
					result = await runGit(`git remote add origin "${safeUrl}"`);
				}
				if (result.ok && opts.fetchAfter) {
					const fetchRes = await runGit('git fetch --prune');
					result.output += `\n${fetchRes.output}`;
				}
			}
		} else if (action === 'remove-origin') {
			result = await runGit('git remote remove origin');
		} else if (action === 'set-identity') {
			const cleanName = String(opts.name || '').trim().replace(/"/g, '');
			const cleanEmail = String(opts.email || '').trim().replace(/"/g, '');
			const scopeFlag = opts.global ? '--global' : '--local';
			if (!cleanName || !cleanEmail) {
				result = {
					ok: false,
					cmd: 'git config',
					output: 'Both Name and Email are required.',
					friendlyError: 'Please enter both your Git Name and Email.'
				};
			} else {
				const r1 = await runGit(`git config ${scopeFlag} user.name "${cleanName}"`);
				const r2 = await runGit(`git config ${scopeFlag} user.email "${cleanEmail}"`);
				result = {
					ok: r1.ok && r2.ok,
					cmd: `git config ${scopeFlag} user.name & user.email`,
					output: `Saved ${scopeFlag.replace('--', '')} Git identity: ${cleanName} <${cleanEmail}>`,
					friendlyError: r1.friendlyError || r2.friendlyError
				};
			}
		} else if (action === 'stage-all') {
			result = await runGit('git add .');
		} else if (action === 'stage-file') {
			const safeFile = sanitizeFilePath(target);
			result = safeFile
				? await runGit(`git add -- "${safeFile}"`)
				: { ok: false, cmd: action, output: 'Missing file path' };
		} else if (action === 'unstage-all') {
			result = await runGit('git reset');
		} else if (action === 'unstage-file') {
			const safeFile = sanitizeFilePath(target);
			result = safeFile
				? await runGit(`git reset HEAD -- "${safeFile}"`)
				: { ok: false, cmd: action, output: 'Missing file path' };
		} else if (action === 'discard-file') {
			const safeFile = sanitizeFilePath(target);
			if (!safeFile) {
				result = { ok: false, cmd: action, output: 'Missing file path' };
			} else {
				await runGit(`git reset HEAD -- "${safeFile}"`);
				result = await runGit(`git checkout -- "${safeFile}"`);
			}
		} else if (action === 'delete-untracked') {
			const safeFile = sanitizeFilePath(target);
			if (!safeFile) {
				result = { ok: false, cmd: action, output: 'Missing file path' };
			} else {
				const fullTarget = path.resolve(activeRepoPath, safeFile);
				if (!fullTarget.startsWith(path.resolve(activeRepoPath))) {
					result = { ok: false, cmd: action, output: 'Blocked path outside repo' };
				} else if (fs.existsSync(fullTarget)) {
					fs.rmSync(fullTarget, { recursive: true, force: true });
					result = {
						ok: true,
						cmd: `delete ${safeFile}`,
						output: `Deleted untracked file: ${safeFile}`
					};
				} else {
					result = { ok: false, cmd: action, output: 'File not found' };
				}
			}
		} else if (action === 'reset-hard-head') {
			result = await runGit('git reset --hard HEAD');
		} else if (action === 'commit') {
			const msg = String(message || '').trim().replace(/"/g, '\\"');
			if (!msg) {
				result = {
					ok: false,
					cmd: 'git commit',
					output: 'Please write a commit message first.',
					friendlyError: 'Please write a short commit message before clicking Commit Staged.'
				};
			} else {
				result = await runGit(`git commit -m "${msg}"`);
			}
		} else if (action === 'undo-last-commit') {
			const mode = target === 'soft' ? '--soft' : '--mixed';
			result = await runGit(`git reset ${mode} HEAD~1`);
		} else if (action === 'push') {
			const branchRes = await runGit('git rev-parse --abbrev-ref HEAD');
			const br = branchRes.ok ? branchRes.rawStdout : '';
			result = br && br !== 'HEAD'
				? await runGit(`git push -u origin ${br}`)
				: await runGit('git push');
		} else if (action === 'fetch') {
			result = await runGit('git fetch --prune');
		} else if (action === 'pull' || action === 'pull-rebase') {
			const branchRes = await runGit('git rev-parse --abbrev-ref HEAD');
			const br = branchRes.ok ? branchRes.rawStdout : '';
			const upstreamCheck = await runGit('git rev-parse --abbrev-ref --symbolic-full-name @{u}');
			const flag = action === 'pull-rebase' ? '--rebase' : '';

			if (upstreamCheck.ok && upstreamCheck.rawStdout) {
				result = await runGit(`git pull ${flag}`.trim());
			} else if (br && br !== 'HEAD') {
				const remoteBrCheck = await runGit(`git ls-remote --heads origin ${br}`);
				if (remoteBrCheck.ok && remoteBrCheck.rawStdout) {
					result = await runGit(`git pull ${flag} origin ${br}`.replace(/\s+/g, ' ').trim());
				} else {
					result = {
						ok: false,
						cmd: `git pull ${flag}`.trim(),
						output: `Branch "${br}" does not exist on GitHub (origin) yet.`,
						friendlyError: `Branch "${br}" is only on your PC right now—click "Push All to origin" in Step 2 first to put it on GitHub.`
					};
				}
			}
		} else if (action === 'merge-abort') {
			const gitDirRes = await runGit('git rev-parse --git-dir');
			const gitDir = gitDirRes.ok
				? path.resolve(activeRepoPath, gitDirRes.rawStdout)
				: path.join(activeRepoPath, '.git');
			const isRebasing =
				fs.existsSync(path.join(gitDir, 'rebase-merge')) ||
				fs.existsSync(path.join(gitDir, 'rebase-apply'));
			const isMerging = fs.existsSync(path.join(gitDir, 'MERGE_HEAD'));

			if (isRebasing) {
				result = await runGit('git rebase --abort');
			} else if (isMerging) {
				result = await runGit('git merge --abort');
			} else {
				result = {
					ok: true,
					cmd: 'merge-abort',
					output: 'No merge or rebase is currently in progress.'
				};
			}
		} else if (action === 'resolve-conflict') {
			const safeFile = sanitizeFilePath(message || target);
			const mode = options && options.mode ? options.mode : target;
			if (!safeFile) {
				result = { ok: false, cmd: action, output: 'Missing conflicted file path' };
			} else if (mode === 'ours') {
				result = await runGit(
					`git checkout --ours -- "${safeFile}" && git add -- "${safeFile}"`
				);
			} else if (mode === 'theirs') {
				result = await runGit(
					`git checkout --theirs -- "${safeFile}" && git add -- "${safeFile}"`
				);
			} else {
				result = await runGit(`git add -- "${safeFile}"`);
			}
		} else if (action === 'checkout') {
			const safeTarget = sanitizeBranchName(target);
			if (!safeTarget) {
				result = { ok: false, cmd: action, output: 'Invalid branch or commit target' };
			} else {
				const localCheck = await runGit(`git show-ref --verify --quiet refs/heads/${safeTarget}`);
				const remoteCheck = await runGit(`git show-ref --verify --quiet refs/remotes/origin/${safeTarget}`);
				if (!localCheck.ok && remoteCheck.ok) {
					result = await runGit(`git checkout -b ${safeTarget} --track origin/${safeTarget}`);
				} else {
					result = await runGit(`git checkout ${safeTarget}`);
				}
			}
		} else if (action === 'create-branch') {
			const branchName = sanitizeBranchName(target);
			if (!branchName) {
				result = { ok: false, cmd: action, output: 'Enter a valid branch name' };
			} else {
				result = await runGit(`git checkout -b ${branchName}`);
				if (result.ok && opts.pushToOrigin) {
					const pushRes = await runGit(`git push -u origin ${branchName}`);
					result.output += `\n${pushRes.output}`;
					if (!pushRes.ok) {
						result.friendlyError =
							pushRes.friendlyError ||
							'Local branch was created, but pushing it to GitHub failed.';
					}
				}
			}
		} else if (action === 'merge-branch') {
			const branchName = sanitizeBranchName(target);
			result = branchName
				? await runGit(`git merge ${branchName}`)
				: { ok: false, cmd: action, output: 'Select a branch to merge' };
		} else if (action === 'delete-branch') {
			const branchName = sanitizeBranchName(target);
			if (!branchName) {
				result = { ok: false, cmd: action, output: 'Select a branch to delete' };
			} else {
				const localCheck = await runGit(`git show-ref --verify --quiet refs/heads/${branchName}`);
				const existsLocally = localCheck.ok;
				const delFlag = opts.force ? '-D' : '-d';
				const outputs = [];
				const cmds = [];
				let ok = true;
				let friendlyError = '';

				if (existsLocally) {
					const localDel = await runGit(`git branch ${delFlag} ${branchName}`);
					cmds.push(localDel.cmd);
					outputs.push(localDel.output);
					if (!localDel.ok) {
						ok = false;
						friendlyError = localDel.friendlyError;
					}
				}

				if (ok && (opts.deleteRemote || !existsLocally)) {
					const remoteDel = await runGit(`git push origin --delete ${branchName}`);
					cmds.push(remoteDel.cmd);
					outputs.push(remoteDel.output);
					if (!remoteDel.ok) {
						ok = false;
						friendlyError = remoteDel.friendlyError || friendlyError;
					}
				}

				result = {
					ok,
					cmd: cmds.join(' && ') || `delete-branch ${branchName}`,
					output: outputs.join('\n') || `Deleted branch ${branchName}`,
					friendlyError
				};
			}
		}

		const state = await getRepoState();
		return sendJson(res, 200, { ...result, state });
	}

	sendJson(res, 404, { ok: false, output: 'Route not found' });
});

server.listen(PORT, '127.0.0.1', () => {
	console.log(`Git Visual Flow running at http://localhost:${PORT}`);
	console.log(`Active repo: ${activeRepoPath}`);
});