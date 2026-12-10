let currentState = null;
let currentInspectData = null;
let originEditorManualOpen = false;
let activeWorkspaceDiff = {
	filePath: '',
	staged: false,
	rawDiff: ''
};

function formatColoredDiff(rawText) {
	const lines = String(rawText || '').split('\n');
	return lines
		.map((line) => {
			const esc = escapeHtml(line);
			if (line.startsWith('+') && !line.startsWith('+++')) {
				return `<span class="diff-line-add">${esc}</span>`;
			}
			if (line.startsWith('-') && !line.startsWith('---')) {
				return `<span class="diff-line-del">${esc}</span>`;
			}
			if (line.startsWith('@@')) {
				return `<span class="diff-line-hunk">${esc}</span>`;
			}
			return esc;
		})
		.join('\n');
}

function showBanner(msg, isInfo = false, showInit = false) {
	const el = document.getElementById('alertBanner');
	const txt = document.getElementById('alertText');
	const initBtn = document.getElementById('initRepoBtn');
	txt.textContent = msg;
	el.className = isInfo ? 'alert-banner info' : 'alert-banner';
	initBtn.style.display = showInit ? 'inline-flex' : 'none';
	el.style.display = 'flex';
}

function hideBanner() {
	document.getElementById('alertBanner').style.display = 'none';
}

function logCommand(cmd, output) {
	const footer = document.getElementById('commandLog');
	footer.textContent = `$ ${cmd}\n${output}`;
}

function clearCommandLog() {
	document.getElementById('commandLog').textContent = 'Ready.';
}

function toggleQuickDiffDrawer(forceOpen = null) {
	const box = document.getElementById('quickDiffBox');
	const toggle = document.getElementById('diffDrawerToggle');
	const shouldOpen = forceOpen !== null ? forceOpen : box.style.display === 'none';
	box.style.display = shouldOpen ? 'block' : 'none';
	toggle.textContent = shouldOpen ? 'Hide ▾' : 'Show ▸';
}

function toggleOriginEditor() {
	originEditorManualOpen = !originEditorManualOpen;
	const box = document.getElementById('inlineOriginBox');
	box.style.display = originEditorManualOpen ? 'flex' : 'none';
}

function backdropClose(event, modalId) {
	if (event.target.id === modalId) {
		document.getElementById(modalId).classList.remove('open');
	}
}

document.addEventListener('keydown', (e) => {
	if (e.key === 'Escape') {
		closeWorkspaceDiffModal();
		closeSetupModal();
		closeBranchModal();
		closeInspectModal();
	}
});

document.getElementById('repoPathInput').addEventListener('keydown', (e) => {
	if (e.key === 'Enter') loadCustomPath(false);
});

document.getElementById('quickNewBranchInput').addEventListener('keydown', (e) => {
	if (e.key === 'Enter') quickCreateBranch();
});

document.getElementById('commitMessage').addEventListener('keydown', (e) => {
	if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
		commitStaged();
	}
});

async function loadState() {
	const res = await fetch('api/state');
	const state = await res.json();
	currentState = state;
	renderAll(state);
}

function renderAll(state) {
	const presetSelect = document.getElementById('presetSelect');
	presetSelect.innerHTML = '';
	(state.presets || []).forEach((p) => {
		const opt = document.createElement('option');
		opt.value = p.path;
		opt.textContent = p.name;
		if (state.activeRepoPath && p.path.toLowerCase() === state.activeRepoPath.toLowerCase()) {
			opt.selected = true;
		}
		presetSelect.appendChild(opt);
	});

	document.getElementById('repoPathInput').value = state.activeRepoPath || '';
	const syncPill = document.getElementById('syncPill');

	if (!state.ok) {
		document.getElementById('branchPill').textContent = 'Branch: Not Initialized';
		syncPill.textContent = state.error || 'Not a Git repo';
		syncPill.className = 'pill pill-sync';
		document.getElementById('modalGitStatus').textContent = 'Not initialized yet';
		document.getElementById('modalInitBtn').disabled = false;
		showBanner(
			state.error || 'Could not load Git repository.',
			false,
			state.isGitRepo === false
		);
		return;
	}

	document.getElementById('modalGitStatus').textContent = 'Git already initialized (.git found)';
	document.getElementById('modalInitBtn').disabled = true;
	document.getElementById('branchPill').textContent = `Branch: ${state.currentBranch}`;

	document.getElementById('quickOriginInput').value = state.originUrl || '';
	document.getElementById('setupOriginInput').value = state.originUrl || '';
	document.getElementById('gitUserNameInput').value = state.gitUserName || '';
	document.getElementById('gitUserEmailInput').value = state.gitUserEmail || '';

	const inlineOriginBox = document.getElementById('inlineOriginBox');
	if (state.hasOrigin && !originEditorManualOpen) {
		inlineOriginBox.style.display = 'none';
	} else {
		inlineOriginBox.style.display = 'flex';
	}

	let syncLabel = 'No GitHub link yet';
	syncPill.className = 'pill pill-sync';
	if (state.hasOrigin) {
		if (!state.hasUpstream) {
			syncLabel = 'Connected • Ready for first push';
		} else if (state.aheadCount === 0 && state.behindCount === 0) {
			syncLabel = '✓ Synced with GitHub';
			syncPill.className = 'pill pill-sync synced';
		} else {
			syncLabel = `${state.aheadCount} ahead • ${state.behindCount} behind GitHub`;
			if (state.behindCount > 0) syncPill.className = 'pill pill-sync behind';
		}
	}
	syncPill.textContent = syncLabel;
	document.getElementById('originUrlLabel').textContent =
		state.originUrl || 'No GitHub link connected yet';

	const conflictBox = document.getElementById('conflictBox');
	const conflictList = document.getElementById('conflictList');
	const conflicts = state.conflictedFiles || [];
	if (conflicts.length > 0) {
		conflictBox.style.display = 'flex';
		conflictList.innerHTML = '';
		conflicts.forEach((file) => {
			const item = document.createElement('div');
			item.className = 'conflict-item';
			item.innerHTML = `
				<div class="file-name" style="color:#fecaca;">${escapeHtml(file)}</div>
				<div class="btn-row">
					<button class="btn-blue btn-xs" onclick="resolveConflict('${escapeAttr(file)}', 'ours')">Keep Mine</button>
					<button class="btn-purple btn-xs" onclick="resolveConflict('${escapeAttr(file)}', 'theirs')">Keep GitHub</button>
					<button class="btn-green btn-xs" onclick="resolveConflict('${escapeAttr(file)}', 'mark')">I Fixed It Manually</button>
				</div>
			`;
			conflictList.appendChild(item);
		});
	} else {
		conflictBox.style.display = 'none';
	}

	const fileList = document.getElementById('fileList');
	const files = state.files || [];
	document.getElementById('fileCountBadge').textContent = `${files.length} file(s)`;
	fileList.innerHTML = '';

	if (files.length === 0) {
		fileList.innerHTML = `
			<div class="empty-state">
				<strong>Working tree clean</strong>
				Edit or create files in your code editor, then click Refresh to stage them here.
			</div>`;
	} else {
		files.forEach((f) => {
			const row = document.createElement('div');
			row.className = 'file-row';

			let badgeHtml = `<span class="badge badge-unstaged">EDITED</span>`;
			if (f.isConflicted) badgeHtml = `<span class="badge badge-conflict">CONFLICT</span>`;
			else if (f.isUntracked) badgeHtml = `<span class="badge badge-untracked">NEW</span>`;
			else if (f.isStaged) badgeHtml = `<span class="badge badge-staged">STAGED</span>`;

			const actionBtns = [];
			actionBtns.push(`<button class="btn-xs" onclick="viewDiff('${escapeAttr(f.path)}', ${f.isStaged}, false)">Diff</button>`);
			actionBtns.push(`<button class="btn-purple btn-xs" onclick="viewDiff('${escapeAttr(f.path)}', ${f.isStaged}, true)" title="Open full screen diff">⛶</button>`);

			if (f.isStaged) {
				actionBtns.push(`<button class="btn-xs" onclick="runAction('unstage-file', '', '${escapeAttr(f.path)}')">Unstage</button>`);
			} else {
				actionBtns.push(`<button class="btn-blue btn-xs" onclick="runAction('stage-file', '', '${escapeAttr(f.path)}')">Stage</button>`);
			}

			if (f.isUntracked) {
				actionBtns.push(`<button class="btn-red btn-xs" onclick="confirmDeleteUntracked('${escapeAttr(f.path)}')">Delete</button>`);
			} else {
				actionBtns.push(`<button class="btn-red btn-xs" onclick="confirmDiscardFile('${escapeAttr(f.path)}')">Reset</button>`);
			}

			row.innerHTML = `
				<div class="file-info">
					${badgeHtml}
					<span class="file-name" title="${escapeAttr(f.path)}">${escapeHtml(f.path)}</span>
				</div>
				<div class="btn-row">${actionBtns.join('')}</div>
			`;
			fileList.appendChild(row);
		});
	}

	const localList = document.getElementById('localCommitList');
	const localCommits = state.localCommits || [];
	const canUndo = localCommits.length > 1;
	document.getElementById('undoCommitBtn').disabled = !canUndo;
	document.getElementById('dropCommitBtn').disabled = !canUndo;
	document.getElementById('forcePushBtn').disabled = !state.hasOrigin || state.isDetached;
	localList.innerHTML = '';

	if (localCommits.length === 0) {
		localList.innerHTML = `
			<div class="empty-state">
				<strong>No local commits yet</strong>
				Stage your files in Step 1 and click Commit Staged to create your first checkpoint.
			</div>`;
	} else {
		localCommits.forEach((c) => {
			const card = document.createElement('div');
			card.className = `commit-card ${c.isUnpushed ? 'unpushed' : 'pushed'}`;
			const statusTag = c.isUnpushed
				? '<span class="badge badge-unstaged">UNPUSHED</span>'
				: '<span class="badge badge-staged">ON GITHUB</span>';
			card.innerHTML = `
				<div class="commit-top">
					<div style="display:flex; align-items:center; gap:6px;">
						<span class="hash">${escapeHtml(c.hash)}</span>
						${statusTag}
					</div>
					<div class="btn-row">
						<button class="btn-xs" onclick="inspectCommit('${escapeAttr(c.hash)}')">Inspect</button>
						<button class="btn-xs" onclick="checkoutCommit('${escapeAttr(c.hash)}')">Checkout</button>
					</div>
				</div>
				<div class="commit-subject">${escapeHtml(c.subject)}</div>
				<div class="step-sub">${escapeHtml(c.author)} • ${escapeHtml(c.date)}</div>
			`;
			localList.appendChild(card);
		});
	}

	const remoteList = document.getElementById('remoteCommitList');
	const remoteCommits = state.remoteCommits || [];
	remoteList.innerHTML = '';

	if (remoteCommits.length === 0) {
		remoteList.innerHTML = `
			<div class="empty-state">
				<strong>No GitHub commits synced</strong>
				Connect your repository URL above and click Push All (or Fetch) to view remote history.
			</div>`;
	} else {
		remoteCommits.forEach((c) => {
			const card = document.createElement('div');
			card.className = 'commit-card pushed';
			card.innerHTML = `
				<div class="commit-top">
					<span class="hash">${escapeHtml(c.hash)}</span>
					<button class="btn-xs" onclick="inspectCommit('${escapeAttr(c.hash)}')">Inspect</button>
				</div>
				<div class="commit-subject">${escapeHtml(c.subject)}</div>
				<div class="step-sub">${escapeHtml(c.author)} • ${escapeHtml(c.date)}</div>
			`;
			remoteList.appendChild(card);
		});
	}

	populateBranchSelects(state);
	syncWorkspaceDiffModalState();
}

function populateBranchSelects(state) {
	const localBranches = state.localBranches || [];
	const remoteBranches = (state.remoteBranches || [])
		.map((b) => b.replace(/^origin\//, ''))
		.filter((b) => b && b !== 'HEAD' && b !== 'origin');

	const allBranchNames = Array.from(new Set([...localBranches, ...remoteBranches]));
	const current = state.currentBranch;

	const checkoutSel = document.getElementById('checkoutBranchSelect');
	const mergeSel = document.getElementById('mergeBranchSelect');
	const deleteSel = document.getElementById('deleteBranchSelect');
	const quickSwitchSel = document.getElementById('quickSwitchBranchSelect');
	const quickDeleteSel = document.getElementById('quickDeleteBranchSelect');

	checkoutSel.innerHTML = '';
	mergeSel.innerHTML = '';
	deleteSel.innerHTML = '';
	quickSwitchSel.innerHTML = '';
	quickDeleteSel.innerHTML = '';

	allBranchNames.forEach((b) => {
		const isLocal = localBranches.includes(b);
		const isRemote = remoteBranches.includes(b);
		const tag = isLocal && isRemote ? 'Local + GitHub' : isLocal ? 'Local' : 'GitHub only';
		const label = b === current ? `${b} (current)` : `${b} [${tag}]`;

		checkoutSel.appendChild(new Option(label, b));
		const qOpt = new Option(label, b);
		if (b === current) qOpt.selected = true;
		quickSwitchSel.appendChild(qOpt);

		if (b !== current) {
			mergeSel.appendChild(new Option(label, b));
			deleteSel.appendChild(new Option(label, b));
			quickDeleteSel.appendChild(new Option(label, b));
		}
	});

	if (mergeSel.options.length === 0) {
		mergeSel.appendChild(new Option('(No other branches)', ''));
	}
	if (deleteSel.options.length === 0) {
		deleteSel.appendChild(new Option('(No other deletable branches)', ''));
		quickDeleteSel.appendChild(new Option('(No deletable branch)', ''));
	}
}

/* Fast-Access Branch Bar Handlers */
async function quickSwitchBranch() {
	const name = document.getElementById('quickSwitchBranchSelect').value;
	if (!name) return;
	if (currentState && name === currentState.currentBranch) {
		showBanner(`Already on branch "${name}".`, true);
		return;
	}
	const res = await runAction('checkout', '', name);
	if (res && res.ok) {
		showBanner(`Switched to branch "${name}"`, true);
	}
}

async function quickCreateBranch() {
	const input = document.getElementById('quickNewBranchInput');
	const name = input.value.trim();
	const pushToOrigin = document.getElementById('quickPushNewBranchCheck').checked;
	if (!name) {
		input.focus();
		return;
	}
	const res = await runAction('create-branch', '', name, { pushToOrigin });
	if (res && res.ok) {
		input.value = '';
		showBanner(`Created & switched to branch "${name}"`, true);
	}
}

async function quickDeleteBranch() {
	const name = document.getElementById('quickDeleteBranchSelect').value;
	if (!name) return;
	const deleteRemote = document.getElementById('quickDeleteRemoteCheck').checked;
	const force = document.getElementById('quickForceDeleteCheck').checked;
	if (
		!confirm(
			`Delete branch "${name}"${deleteRemote ? ' locally AND on GitHub (origin)' : ' locally'}?`
		)
	) {
		return;
	}
	const res = await runAction('delete-branch', '', name, { deleteRemote, force });
	if (res && res.ok) {
		showBanner(`Deleted branch "${name}"`, true);
	}
}

function onPresetChange() {
	const chosen = document.getElementById('presetSelect').value;
	document.getElementById('repoPathInput').value = chosen;
	originEditorManualOpen = false;
	loadCustomPath(false);
}

async function loadCustomPath(savePreset) {
	const repoPath = document.getElementById('repoPathInput').value.trim();
	if (!repoPath) return;

	let presetName = '';
	if (savePreset) {
		presetName = prompt('Preset label (leave blank to use folder name):', '') || '';
	}

	const res = await fetch('api/repo/select', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ repoPath, savePreset, presetName })
	});
	const data = await res.json();
	if (!data.ok) {
		showBanner(data.output || 'Failed to load path.');
		return;
	}

	originEditorManualOpen = false;
	currentState = data.state;
	renderAll(data.state);
	if (data.state && data.state.ok) {
		if (data.pickedFile) {
			showBanner(`Loaded repo folder from file: ${data.pickedFile}`, true);
		} else if (savePreset) {
			showBanner('Saved folder to presets.json!', true);
		} else {
			hideBanner();
		}
	}
}

async function runAction(action, message = '', target = '', options = {}) {
	const res = await fetch('api/action', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ action, message, target, options })
	});
	const data = await res.json();
	logCommand(data.cmd || action, data.output || '');

	if (!data.ok) {
		showBanner(data.friendlyError || data.output || 'Command failed.');
	} else if (data.friendlyError) {
		showBanner(data.friendlyError);
	} else {
		hideBanner();
	}

	if (data.state) {
		currentState = data.state;
		renderAll(data.state);
	}
	return data;
}

/* Repo & GitHub Setup Actions */
function openSetupModal() {
	document.getElementById('setupModal').classList.add('open');
}
function closeSetupModal() {
	document.getElementById('setupModal').classList.remove('open');
}

async function saveOriginFromCard() {
	const url = document.getElementById('quickOriginInput').value.trim();
	const res = await runAction('set-origin', '', url, { fetchAfter: true });
	if (res && res.ok) {
		originEditorManualOpen = false;
		showBanner(`Connected GitHub link: ${url}`, true);
		if (res.state) renderAll(res.state);
	}
}

async function saveOriginFromModal() {
	const url = document.getElementById('setupOriginInput').value.trim();
	const res = await runAction('set-origin', '', url, { fetchAfter: true });
	if (res && res.ok) {
		originEditorManualOpen = false;
		showBanner(`Connected GitHub link: ${url}`, true);
		if (res.state) renderAll(res.state);
	}
}

async function removeOrigin() {
	if (!confirm('Disconnect GitHub (origin) URL from this local repository?')) return;
	originEditorManualOpen = true;
	await runAction('remove-origin');
}

async function saveGitIdentity() {
	const name = document.getElementById('gitUserNameInput').value.trim();
	const email = document.getElementById('gitUserEmailInput').value.trim();
	const global = document.getElementById('globalIdentityCheck').checked;
	const res = await runAction('set-identity', '', '', { name, email, global });
	if (res && res.ok) {
		showBanner(`Saved Git author: ${name} <${email}>`, true);
	}
}

function commitStaged() {
	const msg = document.getElementById('commitMessage').value.trim();
	runAction('commit', msg).then((res) => {
		if (res && res.ok) {
			document.getElementById('commitMessage').value = '';
		}
	});
}

function confirmDiscardFile(filePath) {
	if (confirm(`Discard all uncommitted edits in "${filePath}"? This cannot be undone.`)) {
		runAction('discard-file', '', filePath);
	}
}

function confirmDeleteUntracked(filePath) {
	if (confirm(`Permanently delete untracked file "${filePath}" from disk?`)) {
		runAction('delete-untracked', '', filePath);
	}
}

function confirmResetHard() {
	if (
		confirm(
			'Reset ALL Working Tree & Staging changes back to the last commit? Any uncommitted edits will be lost.'
		)
	) {
		runAction('reset-hard-head');
	}
}

function confirmUndoCommit(mode = 'mixed') {
	const latest = currentState && currentState.localCommits && currentState.localCommits[0];
	if (!latest) return;

	const warnPushed = !latest.isUnpushed
		? '\n\nWARNING: This commit is already on GitHub (origin). After dropping it locally, click "⚡ Force Push" in Step 2 to update GitHub.'
		: '';

	const msg =
		mode === 'hard'
			? `HARD DROP latest commit (${latest.hash}: "${latest.subject}") AND permanently erase its file changes back to the previous commit?${warnPushed}`
			: `Undo latest commit (${latest.hash}: "${latest.subject}") and keep its file edits in Step 1 Working Tree?${warnPushed}`;

	if (confirm(msg)) {
		runAction('undo-last-commit', '', mode);
	}
}

function confirmForcePush() {
	const branch = (currentState && currentState.currentBranch) || 'current branch';
	if (
		confirm(
			`Force Push "${branch}" to GitHub (origin)? This overwrites remote history on "${branch}" so GitHub matches your local commit list.`
		)
	) {
		runAction('force-push');
	}
}

function safePull(mode) {
	const hasEdits = currentState && currentState.files && currentState.files.length > 0;
	if (hasEdits) {
		if (
			!confirm(
				'You still have uncommitted changes in Step 1. Pulling now might cause conflicts if GitHub touched the same files. Continue anyway?'
			)
		) {
			return;
		}
	}
	runAction(mode);
}

function resolveConflict(filePath, mode) {
	runAction('resolve-conflict', filePath, mode, { mode });
}

function checkoutCommit(hash) {
	if (
		confirm(
			`Inspect snapshot at commit ${hash}? This puts your repo into Detached HEAD mode (you can switch back to your branch anytime).`
		)
	) {
		runAction('checkout', '', hash);
	}
}

/* Workspace File Diff & Full-Screen Modal */
async function viewDiff(filePath, staged, openFull = false) {
	toggleQuickDiffDrawer(true);
	document.getElementById('diffDrawerTitle').textContent = `Diff: ${filePath}`;
	const res = await fetch('api/diff', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ filePath, staged })
	});
	const data = await res.json();
	const rawDiff = data.diff || '(No diff output)';

	activeWorkspaceDiff = { filePath, staged, rawDiff };
	const coloredHtml = formatColoredDiff(rawDiff);
	document.getElementById('quickDiffBox').innerHTML = coloredHtml;

	if (openFull || document.getElementById('workspaceDiffModal').classList.contains('open')) {
		openWorkspaceDiffModal();
	}
}

function syncWorkspaceDiffModalState() {
	const { filePath } = activeWorkspaceDiff;
	if (!filePath) return;

	const fileObj = (currentState && currentState.files || []).find((f) => f.path === filePath);
	const isStaged = fileObj ? fileObj.isStaged : activeWorkspaceDiff.staged;
	activeWorkspaceDiff.staged = isStaged;

	const badge = document.getElementById('wsDiffBadge');
	const toggleBtn = document.getElementById('wsDiffStageToggleBtn');

	if (!fileObj) {
		badge.className = 'badge badge-untracked';
		badge.textContent = 'CLEAN / COMMITTED';
		toggleBtn.disabled = true;
	} else {
		toggleBtn.disabled = false;
		if (fileObj.isConflicted) {
			badge.className = 'badge badge-conflict';
			badge.textContent = 'CONFLICT';
		} else if (fileObj.isUntracked) {
			badge.className = 'badge badge-untracked';
			badge.textContent = 'NEW';
		} else if (isStaged) {
			badge.className = 'badge badge-staged';
			badge.textContent = 'STAGED';
		} else {
			badge.className = 'badge badge-unstaged';
			badge.textContent = 'EDITED';
		}

		if (isStaged) {
			toggleBtn.className = 'btn-xs';
			toggleBtn.textContent = '− Unstage File';
		} else {
			toggleBtn.className = 'btn-blue btn-xs';
			toggleBtn.textContent = '+ Stage File';
		}
	}
}

function openWorkspaceDiffModal() {
	document.getElementById('wsDiffModalTitle').textContent =
		activeWorkspaceDiff.filePath || 'Workspace File Diff';
	document.getElementById('wsDiffModalOutput').innerHTML = activeWorkspaceDiff.rawDiff
		? formatColoredDiff(activeWorkspaceDiff.rawDiff)
		: 'Click "Diff" on any file in Step 1 first.';
	syncWorkspaceDiffModalState();
	document.getElementById('workspaceDiffModal').classList.add('open');
}

function closeWorkspaceDiffModal() {
	document.getElementById('workspaceDiffModal').classList.remove('open');
}

async function refreshWorkspaceDiffModal() {
	if (!activeWorkspaceDiff.filePath) return;
	await viewDiff(activeWorkspaceDiff.filePath, activeWorkspaceDiff.staged, true);
}

async function toggleStageFromDiffModal() {
	if (!activeWorkspaceDiff.filePath) return;
	const action = activeWorkspaceDiff.staged ? 'unstage-file' : 'stage-file';
	await runAction(action, '', activeWorkspaceDiff.filePath);
	await viewDiff(activeWorkspaceDiff.filePath, !activeWorkspaceDiff.staged, true);
}

/* Branch Modal Handlers */
function openBranchModal() {
	document.getElementById('branchModal').classList.add('open');
}
function closeBranchModal() {
	document.getElementById('branchModal').classList.remove('open');
}

async function createBranch() {
	const name = document.getElementById('newBranchName').value.trim();
	const pushToOrigin = document.getElementById('pushNewBranchCheck').checked;
	if (!name) return;
	const res = await runAction('create-branch', '', name, { pushToOrigin });
	if (res.ok) {
		document.getElementById('newBranchName').value = '';
		closeBranchModal();
	}
}

async function switchBranch() {
	const name = document.getElementById('checkoutBranchSelect').value;
	if (!name) return;
	const res = await runAction('checkout', '', name);
	if (res.ok) closeBranchModal();
}

async function mergeBranch() {
	const name = document.getElementById('mergeBranchSelect').value;
	if (!name) return;
	await runAction('merge-branch', '', name);
	closeBranchModal();
}

async function deleteBranch() {
	const name = document.getElementById('deleteBranchSelect').value;
	if (!name) return;
	const deleteRemote = document.getElementById('deleteRemoteBranchCheck').checked;
	const force = document.getElementById('forceDeleteBranchCheck').checked;
	if (
		!confirm(
			`Delete branch "${name}"${deleteRemote ? ' locally AND on GitHub (origin)' : ' locally'}?`
		)
	) {
		return;
	}
	const res = await runAction('delete-branch', '', name, { deleteRemote, force });
	if (res.ok) closeBranchModal();
}

/* Inspect Commit Modal */
async function inspectCommit(hash) {
	const res = await fetch('api/commit-detail', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ hash })
	});
	const data = await res.json();
	if (!data.ok) return;

	currentInspectData = data;
	document.getElementById('inspectTitle').textContent = `Inspect Commit ${data.hash}`;
	document.getElementById('inspectMeta').textContent = data.metadata;
	document.getElementById('inspectMeta').style.display = 'none';

	const sel = document.getElementById('inspectFileSelect');
	sel.innerHTML = '';
	(data.changedFiles || []).forEach((f) => {
		sel.appendChild(new Option(`[${f.status}] ${f.path}`, f.path));
	});
	sel.appendChild(new Option('Show All Files', '__ALL__'));

	renderSelectedInspectDiff();
	document.getElementById('inspectModal').classList.add('open');
}

function toggleCommitNote() {
	const meta = document.getElementById('inspectMeta');
	meta.style.display = meta.style.display === 'none' ? 'block' : 'none';
}

function renderSelectedInspectDiff() {
	if (!currentInspectData) return;
	const chosen = document.getElementById('inspectFileSelect').value;
	const out = document.getElementById('inspectDiffOutput');
	const raw =
		chosen === '__ALL__'
			? currentInspectData.fullDiff
			: (currentInspectData.perFileDiffs && currentInspectData.perFileDiffs[chosen]) ||
			currentInspectData.fullDiff;
	out.innerHTML = formatColoredDiff(raw);
}

function closeInspectModal() {
	document.getElementById('inspectModal').classList.remove('open');
}

function escapeHtml(str) {
	return String(str || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function escapeAttr(str) {
	return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

loadState();
