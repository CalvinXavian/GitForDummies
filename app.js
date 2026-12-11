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
	renderGitHubPresetDropdowns(state);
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
			syncLabel = state.remoteIsEmpty
				? 'Connected • Empty GitHub repo'
				: 'Connected • Ready for first push';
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
		const emptyTitle = state.hasOrigin
			? (state.remoteIsEmpty ? 'Remote repository is empty' : 'No remote branch commits fetched yet')
			: 'No GitHub link synced';
		const emptyDesc = state.hasOrigin
			? 'Click "Push All" in Step 2 to upload your branch, or click "Fetch" if you just created a remote branch.'
			: 'Connect your repository URL above and click Push All (or Fetch) to view remote history.';
		remoteList.innerHTML = `
			<div class="empty-state">
				<strong>${escapeHtml(emptyTitle)}</strong>
				${escapeHtml(emptyDesc)}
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

/* GitHub & Author Setup Presets */
function renderGitHubPresetDropdowns(state) {
	const list = (state && state.githubPresets) || [];
	const modalSel = document.getElementById('githubPresetSelect');
	const quickSel = document.getElementById('quickOriginPresetSelect');

	if (modalSel) {
		const prevVal = modalSel.value;
		modalSel.innerHTML = '';
		if (list.length === 0) {
			modalSel.appendChild(new Option('(Belum ada preset GitHub)', ''));
		} else {
			list.forEach((p) => {
				const sub = p.originUrl ? ` — ${p.originUrl}` : '';
				const opt = new Option(`${p.name}${sub}`, p.id);
				if (
					p.id === prevVal ||
					(!prevVal && state.originUrl && p.originUrl && state.originUrl.toLowerCase() === p.originUrl.toLowerCase())
				) {
					opt.selected = true;
				}
				modalSel.appendChild(opt);
			});
		}
	}

	if (quickSel) {
		quickSel.innerHTML = '';
		quickSel.appendChild(new Option('★ Repo Presets...', ''));
		list.forEach((p) => {
			if (p.originUrl) {
				const opt = new Option(p.name, p.id);
				if (state.originUrl && state.originUrl.toLowerCase() === p.originUrl.toLowerCase()) {
					opt.selected = true;
				}
				quickSel.appendChild(opt);
			}
		});
	}
}

function getSelectedGitHubPreset(presetId) {
	const list = (currentState && currentState.githubPresets) || [];
	return list.find((p) => p.id === presetId) || null;
}

function onGitHubPresetSelect() {
	const id = document.getElementById('githubPresetSelect').value;
	const preset = getSelectedGitHubPreset(id);
	if (!preset) return;
	document.getElementById('githubPresetLabelInput').value = preset.name || '';
}

function onQuickOriginPresetPick() {
	const id = document.getElementById('quickOriginPresetSelect').value;
	const preset = getSelectedGitHubPreset(id);
	if (!preset || !preset.originUrl) return;
	document.getElementById('quickOriginInput').value = preset.originUrl;
}

function showSetupNotice(msg, type = 'info') {
	const box = document.getElementById('setupModalNotice');
	if (!box) return;
	if (type === 'success') {
		box.style.background = 'rgba(22, 101, 52, 0.35)';
		box.style.borderColor = '#22c55e';
		box.style.color = '#bbf7d0';
	} else if (type === 'error') {
		box.style.background = 'rgba(153, 27, 27, 0.35)';
		box.style.borderColor = '#ef4444';
		box.style.color = '#fecaca';
	} else {
		box.style.background = 'rgba(30, 58, 138, 0.35)';
		box.style.borderColor = '#3b82f6';
		box.style.color = '#bfdbfe';
	}
	box.textContent = msg;
	box.style.display = 'block';
}

async function applyGitHubPreset(executeNow = false) {
	const id = document.getElementById('githubPresetSelect').value;
	const preset = getSelectedGitHubPreset(id);
	if (!preset) {
		showSetupNotice('Pilih preset GitHub terlebih dahulu dari dropdown.', 'error');
		showBanner('Pilih preset GitHub terlebih dahulu.');
		return;
	}

	if (preset.originUrl) {
		document.getElementById('setupOriginInput').value = preset.originUrl;
		document.getElementById('quickOriginInput').value = preset.originUrl;
	}
	if (preset.gitUserName) {
		document.getElementById('gitUserNameInput').value = preset.gitUserName;
	}
	if (preset.gitUserEmail) {
		document.getElementById('gitUserEmailInput').value = preset.gitUserEmail;
	}
	document.getElementById('globalIdentityCheck').checked = preset.globalIdentity !== false;
	document.getElementById('githubPresetLabelInput').value = preset.name || '';

	if (!executeNow) {
		const msg = `Preset "${preset.name}" dimuat ke form Step B & Step C. Klik "Save GitHub Link" / "Save Name & Email" atau klik "⚡ Apply Now".`;
		showSetupNotice(msg, 'info');
		showBanner(msg, true);
		return;
	}

	let okAll = true;
	let lastErr = '';
	if (preset.originUrl) {
		const resOrigin = await runAction('set-origin', '', preset.originUrl);
		if (!resOrigin || !resOrigin.ok) {
			okAll = false;
			lastErr = (resOrigin && (resOrigin.friendlyError || resOrigin.output)) || 'Gagal memasang origin URL.';
		}
	}
	if (preset.gitUserName && preset.gitUserEmail) {
		const resId = await runAction('set-identity', '', '', {
			name: preset.gitUserName,
			email: preset.gitUserEmail,
			global: preset.globalIdentity !== false
		});
		if (!resId || !resId.ok) {
			okAll = false;
			lastErr = (resId && (resId.friendlyError || resId.output)) || 'Gagal menyimpan author identity.';
		}
	}

	if (okAll) {
		originEditorManualOpen = false;
		const okMsg = `✓ Preset "${preset.name}" berhasil diterapkan!`;
		showSetupNotice(okMsg, 'success');
		showBanner(okMsg, true);
	} else {
		showSetupNotice(`✕ Sebagian/semua pengaturan gagal diterapkan: ${lastErr}`, 'error');
	}
}

async function saveCurrentAsGitHubPreset() {
	const btn = document.getElementById('saveGitHubPresetBtn');
	const labelInput = document.getElementById('githubPresetLabelInput');
	const name = labelInput.value.trim();
	const originUrl = document.getElementById('setupOriginInput').value.trim();
	const gitUserName = document.getElementById('gitUserNameInput').value.trim();
	const gitUserEmail = document.getElementById('gitUserEmailInput').value.trim();
	const globalIdentity = document.getElementById('globalIdentityCheck').checked;

	if (!name) {
		labelInput.focus();
		const err = '✕ Gagal menyimpan: isi nama preset terlebih dahulu (contoh: Timedoor Teamspace).';
		showSetupNotice(err, 'error');
		showBanner(err);
		return;
	}

	if (!originUrl && !gitUserName && !gitUserEmail) {
		const err = '✕ Gagal menyimpan: isi minimal GitHub Repository URL (Step B) atau Author Name/Email (Step C).';
		showSetupNotice(err, 'error');
		showBanner(err);
		return;
	}

	if (btn) btn.disabled = true;
	try {
		const res = await fetch('api/github-presets/save', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ name, originUrl, gitUserName, gitUserEmail, globalIdentity })
		});
		const data = await res.json();
		logCommand('save-github-preset', data.output || '');

		if (!res.ok || !data.ok) {
			const failMsg = `✕ Gagal menyimpan preset: ${data.output || 'Terjadi kesalahan server.'}`;
			showSetupNotice(failMsg, 'error');
			showBanner(failMsg);
			return;
		}

		if (data.state) {
			currentState = data.state;
			renderAll(data.state);
		}
		if (data.preset && data.preset.id) {
			document.getElementById('githubPresetSelect').value = data.preset.id;
		}
		const successMsg = `✓ ${data.output || `Preset "${name}" berhasil disimpan!`}`;
		showSetupNotice(successMsg, 'success');
		showBanner(successMsg, true);
	} catch (err) {
		const netErr = `✕ Gagal menyimpan preset (koneksi ke server lokal gagal): ${err.message}`;
		showSetupNotice(netErr, 'error');
		showBanner(netErr);
	} finally {
		if (btn) btn.disabled = false;
	}
}

async function deleteGitHubPreset() {
	const id = document.getElementById('githubPresetSelect').value;
	const preset = getSelectedGitHubPreset(id);
	if (!preset) {
		showSetupNotice('Tidak ada preset yang dipilih untuk dihapus.', 'error');
		return;
	}
	if (!confirm(`Hapus preset "${preset.name}"?`)) return;

	try {
		const res = await fetch('api/github-presets/delete', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id })
		});
		const data = await res.json();
		if (data.ok) {
			document.getElementById('githubPresetLabelInput').value = '';
			currentState = data.state;
			renderAll(data.state);
			const msg = `✓ Preset "${preset.name}" berhasil dihapus.`;
			showSetupNotice(msg, 'success');
			showBanner(msg, true);
		} else {
			showSetupNotice(`✕ Gagal menghapus preset: ${data.output || 'Error'}`, 'error');
		}
	} catch (err) {
		showSetupNotice(`✕ Gagal menghapus preset: ${err.message}`, 'error');
	}
}

/* Repo & GitHub Setup Actions */
function openSetupModal() {
	document.getElementById('setupModal').classList.add('open');
	const noticeBox = document.getElementById('setupModalNotice');
	const guideBox = document.getElementById('githubAuthGuideBox');
	const badge = document.getElementById('githubAuthStatusBadge');
	const multiBtn = document.getElementById('multiAccountBtn');
	if (noticeBox) noticeBox.style.display = 'none';
	if (guideBox) guideBox.style.display = 'none';
	if (badge && currentState) {
		const helper = currentState.credentialHelper || 'none';
		const multiTxt = currentState.useHttpPath ? ' • Multi-Account ON' : '';
		badge.className = currentState.useHttpPath ? 'pill pill-sync synced' : 'pill pill-sync';
		badge.textContent = `Helper: ${helper}${multiTxt}`;
	}
	if (multiBtn && currentState) {
		multiBtn.textContent = currentState.useHttpPath
			? '✓ Multi-Account Active (Permanent)'
			: 'Enable Multi-Account (Permanent)';
	}
}

async function enableMultiAccountPermanent() {
	const badge = document.getElementById('githubAuthStatusBadge');
	const guideBox = document.getElementById('githubAuthGuideBox');
	const multiBtn = document.getElementById('multiAccountBtn');
	const res = await runAction('enable-multi-account');
	if (res && res.ok) {
		badge.className = 'pill pill-sync synced';
		badge.textContent = '✓ Multi-Account ON (Permanent)';
		if (multiBtn) multiBtn.textContent = '✓ Multi-Account Active (Permanent)';
		guideBox.innerHTML =
			'<b>✓ Berhasil diaktifkan secara permanen:</b> <code>git config --global credential.useHttpPath true</code>.<br/>Sekarang Windows Credential Manager menyimpan sesi login GitHub secara terpisah berdasarkan masing-masing URL repository (Personal vs Organisasi) tanpa saling menimpa.';
		guideBox.style.display = 'block';
		showSetupNotice('✓ Multi-Account GitHub (useHttpPath) berhasil diaktifkan secara permanen di PC ini!', 'success');
	} else {
		const err = (res && (res.friendlyError || res.output)) || 'Gagal mengaktifkan multi-account.';
		showSetupNotice(`✕ ${err}`, 'error');
	}
}

async function openGitLoginWindow() {
	const badge = document.getElementById('githubAuthStatusBadge');
	const guideBox = document.getElementById('githubAuthGuideBox');
	const modalUrl = document.getElementById('setupOriginInput').value.trim();
	badge.className = 'pill pill-sync';
	badge.textContent = 'Opening Git Login...';

	const res = await runAction('open-git-login', '', modalUrl);
	if (res && res.ok) {
		badge.className = 'pill pill-sync synced';
		badge.textContent = '✓ Git Authenticated';
		guideBox.innerHTML =
			'<b>✓ Sudah Login & Terhubung:</b> Akun Git di PC ini sudah memiliki akses ke repository tersebut tanpa perlu login ulang.';
		showSetupNotice('✓ Akun Git sudah terautentikasi dan berhasil terhubung ke repository!', 'success');
	} else {
		badge.className = 'pill pill-sync behind';
		badge.textContent = 'Waiting for Login...';
		guideBox.innerHTML =
			'<b>Jendela Git Login dibuka:</b> Jika muncul popup browser GitHub / jendela terminal Git, silakan login dengan akun GitHub yang memiliki izin ke repo tersebut. Setelah selesai, klik <b>Test GitHub Connection</b>.';
		showSetupNotice('Jendela login Git dibuka. Selesaikan login lalu klik "Test GitHub Connection".', 'info');
	}
	guideBox.style.display = 'block';
}
function closeSetupModal() {
	document.getElementById('setupModal').classList.remove('open');
}

async function testGitHubAccess() {
	const badge = document.getElementById('githubAuthStatusBadge');
	const guideBox = document.getElementById('githubAuthGuideBox');
	const modalUrl = document.getElementById('setupOriginInput').value.trim();

	badge.className = 'pill pill-sync';
	badge.textContent = 'Checking access...';

	const res = await runAction('test-github-access', '', modalUrl);
	const details = (res && res.authDetails) || {};

	if (res && res.ok) {
		badge.className = 'pill pill-sync synced';
		badge.textContent = details.isEmpty ? '✓ Connected (Empty Repo)' : '✓ GitHub Access OK';
	} else {
		badge.className = 'pill pill-sync behind';
		badge.textContent = '✕ Access / Repo Issue';
	}

	const steps = [];
	if (!res || !res.ok) {
		steps.push(`<b>1. Pastikan repository sudah dibuat di GitHub:</b> Buka GitHub di browser dan pastikan URL <code>${escapeHtml(details.targetUrl || modalUrl || '(belum diisi)')}</code> benar-benar ada.`);
		if (details.isSsh) {
			steps.push('<b>2. Cek SSH Key di PC:</b> Jalankan <code>ssh -T git@github.com</code> di terminal dan pastikan <code>~/.ssh/id_ed25519.pub</code> sudah terdaftar di GitHub Settings → SSH and GPG keys.');
		} else {
			steps.push('<b>2. Refresh Login HTTPS di Windows Credential Manager:</b> Klik tombol <b>Refresh / Reset GitHub Login</b> di atas untuk menghapus kredensial GitHub lama, lalu login dengan akun yang punya izin ke repository ini.');
		}
		steps.push('<b>3. Cek Izin Organisasi / Collaborator:</b> Jika repo milik organisasi (seperti <code>curriculummakers-timedoor</code>) atau Private, akun GitHub-mu harus sudah diundang sebagai member/collaborator.');
	} else {
		steps.push(`<b>Status:</b> ${escapeHtml(res.guidance || 'PC berhasil terhubung ke GitHub.')}`);
		steps.push(`<b>Credential Helper Aktif:</b> <code>${escapeHtml(details.credentialHelper || 'default')}</code>`);
	}

	guideBox.innerHTML = steps.join('<br/>');
	guideBox.style.display = 'block';
}

async function openGitHubLoginHelper() {
	const badge = document.getElementById('githubAuthStatusBadge');
	const guideBox = document.getElementById('githubAuthGuideBox');
	badge.className = 'pill pill-sync';
	badge.textContent = 'Resetting credentials...';

	const res = await runAction('reset-github-credentials');
	if (res && res.ok) {
		badge.className = 'pill pill-sync synced';
		badge.textContent = '✓ Login Refreshed & Verified';
		guideBox.innerHTML =
			'<b>Berhasil:</b> Sesi login GitHub di Windows Credential Manager telah diperbarui dan akses ke repository terverifikasi.';
	} else {
		badge.className = 'pill pill-sync behind';
		badge.textContent = 'Action Needed on GitHub';
		guideBox.innerHTML =
			'<b>Kredensial lama sudah dihapus.</b> Jika jendela login browser GitHub muncul, login dengan akun yang memiliki akses ke repo tersebut. Jika masih gagal, pastikan repository sudah dibuat di GitHub dan akunmu sudah ditambahkan sebagai collaborator/member.';
	}
	guideBox.style.display = 'block';
}

async function saveOriginFromCard() {
	const url = document.getElementById('quickOriginInput').value.trim();
	const res = await runAction('set-origin', '', url);
	if (res && res.ok) {
		originEditorManualOpen = false;
		if (!res.friendlyError) {
			showBanner(`Connected & synced GitHub link: ${url}`, true);
		}
		if (res.state) renderAll(res.state);
	}
}

async function saveOriginFromModal() {
	const url = document.getElementById('setupOriginInput').value.trim();
	const res = await runAction('set-origin', '', url);
	if (res && res.ok) {
		originEditorManualOpen = false;
		if (!res.friendlyError) {
			showBanner(`Connected & synced GitHub link: ${url}`, true);
		}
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
