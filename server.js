const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const PORT = 3005;
const PRESETS_FILE = path.join(__dirname, 'presets.json');
const GITHUB_PRESETS_FILE = path.join(__dirname, 'github_presets.json');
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

function loadGitHubPresets() {
	try {
		if (fs.existsSync(GITHUB_PRESETS_FILE)) {
			const parsed = JSON.parse(fs.readFileSync(GITHUB_PRESETS_FILE, 'utf8'));
			if (Array.isArray(parsed) && parsed.length > 0) {
				return parsed.map((p, idx) => ({
					id: p.id || `gh-${idx + 1}`,
					name: p.name || 'GitHub Preset',
					originUrl: String(p.originUrl || '').trim(),
					gitUserName: String(p.gitUserName || '').trim(),
					gitUserEmail: String(p.gitUserEmail || '').trim(),
					globalIdentity: p.globalIdentity !== false
				}));
			}
		}
	} catch (_) { }

	const initial = [
		{
			id: 'timedoor-teamspace',
			name: 'Timedoor • Curriculum Teamspace',
			originUrl: 'https://github.com/curriculummakers-timedoor/curriculum-development-teamspace.git',
			gitUserName: 'Pius Calvin Xavian Alfa Rizky',
			gitUserEmail: '',
			globalIdentity: false
		},
		{
			id: 'personal-teamspace',
			name: 'Personal • CalvinXavian/teamspace',
			originUrl: 'https://github.com/CalvinXavian/teamspace.git',
			gitUserName: 'CalvinXavian',
			gitUserEmail: '',
			globalIdentity: true
		}
	];
	saveGitHubPresets(initial);
	return initial;
}

function saveGitHubPresets(list) {
	fs.writeFileSync(GITHUB_PRESETS_FILE, JSON.stringify(list, null, 2), 'utf8');
}

let presets = loadPresets();
let githubPresets = loadGitHubPresets();
let activeRepoPath = normalizeSlash(
	process.env.REPO_PATH ||
	(presets[0] && presets[0].path) ||
	DEFAULT_PRESET_PATH
);

function translateGitError(rawOutput = '') {
	const msg = String(rawOutput || '');
	if (!msg) return '';

	if (/not a git repository/i.test(msg)) {
		return 'Folder ini belum menjadi repository Git. Klik "Initialize Git Here" di atas untuk mulai melacaknya.';
	}
	if (/Author identity unknown|Please tell me who you are/i.test(msg)) {
		return 'Git belum mengetahui Nama dan Email kamu. Klik "Repo & GitHub Setup" di atas untuk mengisinya.';
	}
	if (/non-fast-forward|fetch first|Updates were rejected/i.test(msg)) {
		return 'GitHub memiliki commit lebih baru dari cabang lokal. Klik "Pull --rebase" untuk menggabungkannya, atau "Force Push" jika sengaja rollback commit.';
	}
	if (/Please commit your changes or stash them|Your local changes to the following files would be overwritten/i.test(msg)) {
		return 'Ada perubahan lokal yang belum di-commit dan akan tertimpa. Commit atau reset terlebih dahulu sebelum pull atau pindah branch.';
	}
	if (/CONFLICT|Automatic merge failed|fix conflicts/i.test(msg)) {
		return 'Merge conflict! Kamu dan GitHub mengubah baris yang sama. Gunakan kotak conflict di Step 1 untuk memilih versi Mine, GitHub, atau perbaiki manual.';
	}
	if (/Authentication failed|could not read Username|Permission denied/i.test(msg)) {
		return 'Login/izin GitHub gagal. Klik "Repo & GitHub Setup" -> "Test GitHub Connection" atau periksa kredensial GitHub di Windows Credential Manager.';
	}
	if (/Could not resolve host|unable to access|Repository not found/i.test(msg)) {
		return 'Repository GitHub tidak ditemukan atau akun Git di PC belum punya akses. Pastikan repo sudah dibuat di GitHub dan akunmu terdaftar sebagai member/collaborator.';
	}
	if (/no tracking information|has no upstream branch/i.test(msg)) {
		return 'Branch ini belum ada di GitHub. Klik "Push All" di Step 2 terlebih dahulu.';
	}
	if (/already exists/i.test(msg) && /branch/i.test(msg)) {
		return 'Branch dengan nama tersebut sudah ada. Gunakan nama branch lain.';
	}
	if (/Cannot delete branch .* checked out/i.test(msg)) {
		return 'Tidak bisa menghapus branch yang sedang aktif dipakai. Pindah ke branch lain (misalnya main) terlebih dahulu.';
	}
	if (/is not fully merged/i.test(msg)) {
		return 'Branch tersebut memiliki commit yang belum di-merge. Centang "Force" untuk menghapus paksa (-D).';
	}
	return '';
}

function runGit(cmd, cwd = activeRepoPath, extraEnv = {}) {
	return new Promise((resolve) => {
		exec(
			cmd,
			{
				cwd,
				maxBuffer: 1024 * 1024 * 8,
				windowsHide: true,
				env: { ...process.env, ...extraEnv }
			},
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
	if (!cleaned || /["'`; &|<>]/.test(cleaned)) return '';
	return cleaned;
}

async function getRepoState() {
	if (!activeRepoPath || !fs.existsSync(activeRepoPath)) {
		return {
			ok: false,
			activeRepoPath,
			presets,
			githubPresets,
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
			githubPresets,
			error: 'Selected folder does not have a .git repository yet.'
		};
	}

	const userNameRes = await runGit('git config user.name');
	const userEmailRes = await runGit('git config user.email');
	const credHelperRes = await runGit('git config credential.helper');
	const useHttpPathRes = await runGit('git config --global --get credential.useHttpPath');
	const gitUserName = userNameRes.ok ? userNameRes.rawStdout : '';
	const gitUserEmail = userEmailRes.ok ? userEmailRes.rawStdout : '';
	const credentialHelper = credHelperRes.ok ? credHelperRes.rawStdout : '';
	const useHttpPath = useHttpPathRes.ok && useHttpPathRes.rawStdout.toLowerCase() === 'true';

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
			.filter((b) => b && b !== 'HEAD' && b !== 'origin')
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
	let remoteReachable = null;
	let remoteIsEmpty = false;

	if (!isDetached && hasOrigin) {
		const upstreamRef = `refs/remotes/origin/${currentBranch}`;
		const upstreamExists = await runGit(`git show-ref --verify --quiet ${upstreamRef}`);
		if (upstreamExists.ok) {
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

	let remoteCommits = [];
	if (hasOrigin) {
		const candidateRef =
			!isDetached && remoteBranches.includes(currentBranch)
				? `refs/remotes/origin/${currentBranch}`
				: remoteBranches.includes('main')
					? 'refs/remotes/origin/main'
					: '';

		if (candidateRef) {
			const shortRef = candidateRef.replace(/^refs\/remotes\//, '');
			const remoteLogRes = await runGit(
				`git log ${shortRef} -n 15 --pretty=format:"%h||%s||%an||%ar"`
			);
			remoteCommits =
				remoteLogRes.ok && remoteLogRes.rawStdout
					? remoteLogRes.rawStdout.split('\n').map((row) => {
						const [hash, subject, author, date] = row.split('||');
						return { hash, subject, author, date };
					})
					: [];
		} else {
			remoteIsEmpty = true;
		}
	}

	return {
		ok: true,
		isGitRepo: true,
		activeRepoPath,
		presets,
		githubPresets,
		gitUserName,
		gitUserEmail,
		credentialHelper,
		useHttpPath,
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
		remoteReachable,
		remoteIsEmpty,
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

function serveStaticFile(res, fileName, contentType) {
	const filePath = path.join(__dirname, fileName);
	fs.readFile(filePath, 'utf8', (err, content) => {
		if (err) {
			res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
			return res.end(`Could not load ${fileName}`);
		}
		res.writeHead(200, {
			'Content-Type': `${contentType}; charset=utf-8`,
			'Cache-Control': 'no-store'
		});
		res.end(content);
	});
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
		return serveStaticFile(res, 'index.html', 'text/html');
	}
	if (req.method === 'GET' && url.pathname === '/style.css') {
		return serveStaticFile(res, 'style.css', 'text/css');
	}
	if (req.method === 'GET' && url.pathname === '/app.js') {
		return serveStaticFile(res, 'app.js', 'application/javascript');
	}

	if (req.method === 'GET' && url.pathname === '/api/state') {
		const state = await getRepoState();
		return sendJson(res, 200, state);
	}

	if (req.method === 'POST' && url.pathname === '/api/github-presets/save') {
		try {
			const { id, name, originUrl, gitUserName, gitUserEmail, globalIdentity } = await parseBody(req);
			const cleanName = String(name || '').trim();
			const rawUrl = String(originUrl || '').trim();
			const cleanUrl = sanitizeRemoteUrl(rawUrl);
			const cleanUser = String(gitUserName || '').trim();
			const cleanEmail = String(gitUserEmail || '').trim();

			if (!cleanName) {
				return sendJson(res, 400, { ok: false, output: 'Nama preset wajib diisi sebelum menyimpan.' });
			}
			if (rawUrl && !cleanUrl) {
				return sendJson(res, 400, { ok: false, output: 'Format GitHub URL tidak valid (mengandung karakter terlarang).' });
			}
			if (!cleanUrl && !cleanUser && !cleanEmail) {
				return sendJson(res, 400, { ok: false, output: 'Isi minimal GitHub URL (Step B) atau Author Name/Email (Step C) terlebih dahulu.' });
			}

			const existingIdx = githubPresets.findIndex(
				(p) => (id && p.id === id) || p.name.toLowerCase() === cleanName.toLowerCase()
			);
			const record = {
				id: existingIdx >= 0 ? githubPresets[existingIdx].id : `gh-${Date.now()}`,
				name: cleanName,
				originUrl: cleanUrl,
				gitUserName: cleanUser,
				gitUserEmail: cleanEmail,
				globalIdentity: globalIdentity !== false
			};
			const isUpdate = existingIdx >= 0;
			if (isUpdate) {
				githubPresets[existingIdx] = record;
			} else {
				githubPresets.push(record);
			}
			saveGitHubPresets(githubPresets);
			const state = await getRepoState();
			return sendJson(res, 200, {
				ok: true,
				isUpdate,
				output: isUpdate
					? `Preset "${cleanName}" berhasil diperbarui di github_presets.json.`
					: `Preset baru "${cleanName}" berhasil disimpan ke github_presets.json.`,
				preset: record,
				state
			});
		} catch (err) {
			return sendJson(res, 500, {
				ok: false,
				output: `Gagal menulis file github_presets.json: ${err.message}`
			});
		}
	}

	if (req.method === 'POST' && url.pathname === '/api/github-presets/delete') {
		const { id } = await parseBody(req);
		githubPresets = githubPresets.filter((p) => p.id !== id);
		saveGitHubPresets(githubPresets);
		const state = await getRepoState();
		return sendJson(res, 200, { ok: true, state });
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
		} else if (action === 'test-github-access') {
			const urlRes = await runGit('git remote get-url origin');
			const targetUrl = sanitizeRemoteUrl(target) || (urlRes.ok ? urlRes.rawStdout : '');
			const credRes = await runGit('git config credential.helper');
			const helperName = credRes.ok && credRes.rawStdout ? credRes.rawStdout : 'not configured';

			const isSsh = /^git@|^ssh:\/\//i.test(targetUrl);
			let sshNote = '';
			if (isSsh) {
				const sshCheck = await runGit('ssh -T -o BatchMode=yes -o ConnectTimeout=5 git@github.com');
				sshNote = sshCheck.output;
			}

			if (!targetUrl) {
				const genericProbe = await runGit('git ls-remote https://github.com/octocat/Hello-World.git HEAD', activeRepoPath, {
					GIT_TERMINAL_PROMPT: '0'
				});
				result = {
					ok: genericProbe.ok,
					cmd: 'git config credential.helper && git ls-remote (GitHub reachability)',
					output: `Credential helper: ${helperName}\n${genericProbe.output}`,
					authDetails: {
						hasOrigin: false,
						isSsh: false,
						credentialHelper: helperName,
						reachable: genericProbe.ok,
						repoExists: null,
						isEmpty: false
					},
					friendlyError: genericProbe.ok
						? 'Koneksi ke GitHub berhasil, tetapi belum ada link repository (origin) yang tersimpan di proyek ini.'
						: 'Tidak dapat terhubung ke GitHub. Periksa koneksi internet atau konfigurasi Git di PC.'
				};
			} else {
				const probe = await runGit(`git ls-remote "${targetUrl}"`, activeRepoPath, {
					GIT_TERMINAL_PROMPT: '0'
				});
				const isEmpty = probe.ok && !probe.rawStdout;
				const notFoundOrNoAccess = !probe.ok && /Repository not found|Authentication failed|Permission denied|could not read Username/i.test(probe.output);

				let guidance = '';
				if (probe.ok && isEmpty) {
					guidance = 'Akses GitHub berhasil! Repository baru masih kosong dan siap untuk "Push All".';
				} else if (probe.ok) {
					guidance = 'Akses GitHub berhasil! Repository ditemukan dan akun Git di PC punya izin akses.';
				} else if (notFoundOrNoAccess) {
					guidance = isSsh
						? 'Gagal mengakses repo via SSH. Pastikan SSH key (~/.ssh/id_ed25519.pub) sudah ditambahkan ke akun GitHub yang memiliki akses ke repo ini.'
						: 'Repository tidak ditemukan atau akun Git di Windows Credential Manager belum punya akses ke repo ini. Klik "Refresh / Reset GitHub Login" untuk menghapus sesi lama lalu login ulang.';
				} else {
					guidance = probe.friendlyError || 'Gagal menghubungi GitHub. Periksa URL dan koneksi internet.';
				}

				result = {
					ok: probe.ok,
					cmd: `git ls-remote "${targetUrl}"`,
					output: [`Credential helper: ${helperName}`, sshNote, probe.output].filter(Boolean).join('\n'),
					authDetails: {
						hasOrigin: true,
						targetUrl,
						isSsh,
						credentialHelper: helperName,
						reachable: probe.ok,
						repoExists: probe.ok,
						isEmpty
					},
					friendlyError: probe.ok ? '' : guidance,
					guidance
				};
			}
		} else if (action === 'enable-multi-account') {
			const r1 = await runGit('git config --global credential.useHttpPath true');
			const helperCheck = await runGit('git config --global credential.helper');
			let r2 = { ok: true, output: '' };
			if (!helperCheck.ok || !helperCheck.rawStdout) {
				r2 = await runGit('git config --global credential.helper manager');
			}
			const verify = await runGit('git config --global --get credential.useHttpPath');
			const active = verify.ok && verify.rawStdout.toLowerCase() === 'true';
			result = {
				ok: r1.ok && r2.ok && active,
				cmd: 'git config --global credential.useHttpPath true',
				output: active
					? 'Permanently enabled credential.useHttpPath = true. Kredensial setiap URL repository GitHub kini disimpan terpisah di PC ini.'
					: [r1.output, r2.output].filter(Boolean).join('\n'),
				friendlyError: active ? '' : 'Gagal mengaktifkan credential.useHttpPath secara global.'
			};
		} else if (action === 'open-git-login') {
			await runGit('git config --global credential.useHttpPath true');
			const helperCheck = await runGit('git config credential.helper');
			if (!helperCheck.ok || !helperCheck.rawStdout) {
				await runGit('git config --global credential.helper manager');
			}
			const urlRes = await runGit('git remote get-url origin');
			const targetUrl = sanitizeRemoteUrl(target) || (urlRes.ok ? urlRes.rawStdout : 'https://github.com');
			const probe = await runGit(`git ls-remote "${targetUrl}"`);
			if (probe.ok) {
				result = {
					ok: true,
					cmd: `git ls-remote "${targetUrl}"`,
					output: `Git terautentikasi dan berhasil mengakses: ${targetUrl}\n${probe.output}`.trim()
				};
			} else {
				const safeCmdUrl = targetUrl.replace(/"/g, '');
				const startLoginShell = await runGit(
					`cmd /c start "GitHub Login" cmd /k "echo === GitHub Login & Access Check === && echo Target: ${safeCmdUrl} && git ls-remote ${safeCmdUrl}"`
				);
				result = {
					ok: false,
					cmd: `git ls-remote "${targetUrl}"`,
					output: `${probe.output}\n${startLoginShell.ok ? 'Opened Windows Git Login prompt window.' : ''}`.trim(),
					friendlyError:
						'Jendela login Git / browser GitHub dipicu. Silakan selesaikan login dengan akun yang memiliki izin ke repository tersebut, lalu klik "Test GitHub Connection".'
				};
			}
		} else if (action === 'reset-github-credentials') {
			const helperCheck = await runGit('git config credential.helper');
			if (!helperCheck.ok || !helperCheck.rawStdout) {
				await runGit('git config --global credential.helper manager');
			}
			const rejectRes = await runGit(
				'node -e "const cp=require(\'child_process\'); const p=cp.spawn(\'git\',[\'credential\',\'reject\']); p.stdin.write(\'protocol=https\\nhost=github.com\\n\\n\'); p.stdin.end();"'
			);
			const urlRes = await runGit('git remote get-url origin');
			const targetUrl = urlRes.ok ? urlRes.rawStdout : '';

			let recheckOutput = 'Cleared cached github.com credentials in Windows Credential Manager.';
			let recheckOk = true;
			let friendlyError = '';

			if (targetUrl && /^https?:\/\//i.test(targetUrl)) {
				const probe = await runGit(`git ls-remote "${targetUrl}"`);
				recheckOk = probe.ok;
				recheckOutput += `\n${probe.output}`;
				if (!probe.ok) {
					friendlyError =
						'Kredensial lama sudah dihapus, tetapi akses ke repository masih ditolak. Pastikan repo sudah dibuat di GitHub dan akun yang kamu pakai login memang member/collaborator repo tersebut.';
				}
			}

			result = {
				ok: recheckOk && rejectRes.ok,
				cmd: 'git credential reject (host=github.com)',
				output: recheckOutput,
				friendlyError
			};
		} else if (action === 'set-origin') {
			const safeUrl = sanitizeRemoteUrl(target);
			if (!safeUrl) {
				result = {
					ok: false,
					cmd: 'git remote',
					output: 'Please paste a valid GitHub repository URL (HTTPS or SSH).',
					friendlyError: 'Tempel link repository GitHub yang valid terlebih dahulu (contoh: https://github.com/username/repo.git).'
				};
			} else {
				const checkOrigin = await runGit('git remote get-url origin');
				const setRes = checkOrigin.ok
					? await runGit(`git remote set-url origin "${safeUrl}"`)
					: await runGit(`git remote add origin "${safeUrl}"`);

				if (!setRes.ok) {
					result = setRes;
				} else {
					const existingRemotes = await runGit('git for-each-ref --format="%(refname)" refs/remotes/origin/');
					if (existingRemotes.ok && existingRemotes.rawStdout) {
						for (const refName of existingRemotes.rawStdout.split('\n').map((r) => r.trim()).filter(Boolean)) {
							await runGit(`git update-ref -d "${refName}"`);
						}
					}

					const probeRes = await runGit(`git ls-remote "${safeUrl}"`);
					if (!probeRes.ok) {
						result = {
							ok: false,
							cmd: `git remote set-url origin "${safeUrl}"`,
							output: `${setRes.output}\n${probeRes.output}`.trim(),
							friendlyError:
								'Link origin sudah tersimpan di lokal, tetapi repository belum ditemukan atau tidak bisa diakses di GitHub. Buka "Repo & GitHub Setup" -> Step D untuk cek login & izin akses PC.'
						};
					} else if (!probeRes.rawStdout) {
						result = {
							ok: true,
							cmd: `git remote set-url origin "${safeUrl}"`,
							output: `${setRes.output}\nConnected to empty remote repository.`,
							friendlyError:
								'Link tersambung ke repository GitHub baru yang masih kosong. Klik "Push All" di Step 2 untuk mengupload commit pertamamu.'
						};
					} else {
						const fetchRes = await runGit('git fetch --prune origin');
						result = {
							ok: fetchRes.ok,
							cmd: `${setRes.cmd} && git fetch --prune origin`,
							output: [setRes.output, fetchRes.output].filter(Boolean).join('\n'),
							friendlyError: fetchRes.friendlyError || ''
						};
					}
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
					friendlyError: 'Isi Nama dan Email Git terlebih dahulu.'
				};
			} else {
				const r1 = await runGit(`git config ${scopeFlag} user.name "${cleanName}"`);
				const r2 = await runGit(`git config ${scopeFlag} user.email "${cleanEmail}"`);
				if (opts.global && r1.ok && r2.ok) {
					await runGit('git config --local --unset-all user.name');
					await runGit('git config --local --unset-all user.email');
				}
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
					friendlyError: 'Tulis pesan commit terlebih dahulu sebelum klik Commit Staged.'
				};
			} else {
				result = await runGit(`git commit -m "${msg}"`);
			}
		} else if (action === 'undo-last-commit') {
			const mode = target === 'hard' ? '--hard' : target === 'soft' ? '--soft' : '--mixed';
			result = await runGit(`git reset ${mode} HEAD~1`);
		} else if (action === 'push') {
			const branchRes = await runGit('git rev-parse --abbrev-ref HEAD');
			const br = branchRes.ok ? branchRes.rawStdout : '';
			result = br && br !== 'HEAD'
				? await runGit(`git push -u origin ${br}`)
				: await runGit('git push');
		} else if (action === 'force-push') {
			const branchRes = await runGit('git rev-parse --abbrev-ref HEAD');
			const br = branchRes.ok ? branchRes.rawStdout : '';
			result = br && br !== 'HEAD'
				? await runGit(`git push --force-with-lease -u origin ${br}`)
				: await runGit('git push --force-with-lease');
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
						friendlyError: `Branch "${br}" baru ada di PC lokal—klik "Push All" di Step 2 terlebih dahulu.`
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
							'Branch lokal berhasil dibuat, tetapi gagal di-push ke GitHub.';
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
				const currentRes = await runGit('git rev-parse --abbrev-ref HEAD');
				const activeBranch = currentRes.ok ? currentRes.rawStdout : '';

				if (branchName === activeBranch) {
					result = {
						ok: false,
						cmd: `git branch -D ${branchName}`,
						output: `Cannot delete "${branchName}" because it is currently checked out.`,
						friendlyError: `Pindah ke branch lain (seperti main) sebelum menghapus "${branchName}".`
					};
				} else {
					const localCheck = await runGit(`git show-ref --verify --quiet refs/heads/${branchName}`);
					const remoteTrackCheck = await runGit(`git show-ref --verify --quiet refs/remotes/origin/${branchName}`);
					const existsLocally = localCheck.ok;
					const existsRemoteTrack = remoteTrackCheck.ok;
					const delFlag = opts.force ? '-D' : '-d';
					const outputs = [];
					const cmds = [];
					let ok = true;
					let friendlyError = '';

					if (existsLocally) {
						const localDel = await runGit(`git branch ${delFlag} "${branchName}"`);
						cmds.push(localDel.cmd);
						outputs.push(localDel.output);
						if (!localDel.ok) {
							ok = false;
							friendlyError = localDel.friendlyError;
						}
					}

					if (ok && (opts.deleteRemote || !existsLocally)) {
						const remoteDel = await runGit(`git push origin --delete "${branchName}"`);
						cmds.push(remoteDel.cmd);
						outputs.push(remoteDel.output);
						if (!remoteDel.ok) {
							if (opts.force && existsRemoteTrack && /remote ref does not exist/i.test(remoteDel.output)) {
								const pruneTrack = await runGit(`git branch -dr "origin/${branchName}"`);
								cmds.push(pruneTrack.cmd);
								outputs.push(pruneTrack.output);
								ok = pruneTrack.ok;
							} else {
								ok = false;
								friendlyError = remoteDel.friendlyError || friendlyError;
							}
						}
					}

					if (cmds.length === 0) {
						ok = false;
						outputs.push(`Branch "${branchName}" was not found locally or on origin.`);
					}

					result = {
						ok,
						cmd: cmds.join(' && ') || `delete-branch ${branchName}`,
						output: outputs.join('\n'),
						friendlyError
					};
				}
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
