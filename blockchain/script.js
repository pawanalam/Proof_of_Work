"use strict";

// This local simulation uses the browser's native Web Crypto SHA-256 implementation.
const DEFAULT_DIFFICULTY = 3;
const MAX_DIFFICULTY = 5;

const elements = {
  form: document.querySelector("#transaction-form"),
  sender: document.querySelector("#sender"),
  receiver: document.querySelector("#receiver"),
  amount: document.querySelector("#amount"),
  difficulty: document.querySelector("#difficulty"),
  difficultyValue: document.querySelector("#difficulty-value"),
  statDifficulty: document.querySelector("#stat-difficulty"),
  statBlocks: document.querySelector("#stat-blocks"),
  statTransactions: document.querySelector("#stat-transactions"),
  statStatus: document.querySelector("#stat-status"),
  statusFoot: document.querySelector("#status-foot"),
  statusIndicator: document.querySelector("#status-indicator"),
  statusValue: document.querySelector(".status-value"),
  pendingCount: document.querySelector("#pending-count"),
  pendingList: document.querySelector("#pending-list"),
  startMining: document.querySelector("#start-mining"),
  stopMining: document.querySelector("#stop-mining"),
  miningMessage: document.querySelector("#mining-message"),
  progressPercent: document.querySelector("#progress-percent"),
  progressFill: document.querySelector("#progress-fill"),
  attempts: document.querySelector("#attempts"),
  elapsed: document.querySelector("#elapsed"),
  currentNonce: document.querySelector("#current-nonce"),
  liveHash: document.querySelector("#live-hash"),
  hashTarget: document.querySelector("#hash-target"),
  mineResult: document.querySelector("#mine-result"),
  blockchain: document.querySelector("#blockchain"),
  validateChain: document.querySelector("#validate-chain"),
  resetChain: document.querySelector("#reset-chain"),
  validationMessage: document.querySelector("#validation-message")
};

let chain = [];
let pendingTransactions = [];
let mining = false;
let stopRequested = false;
let difficulty = DEFAULT_DIFFICULTY;
let miningTimer = null;

function bytesToHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return bytesToHex(new Uint8Array(digest));
}

function blockPayload(block) {
  return JSON.stringify({
    index: block.index,
    timestamp: block.timestamp,
    transactions: block.transactions,
    previousHash: block.previousHash,
    nonce: block.nonce,
    difficulty: block.difficulty
  });
}

function waitForPaint() {
  return new Promise(resolve => window.setTimeout(resolve, 0));
}

function formatAmount(amount) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(amount);
}

function setNetworkStatus(label, foot, state = "ready") {
  elements.statStatus.textContent = label;
  elements.statusFoot.textContent = foot;
  elements.statusValue.classList.toggle("mining", state === "mining");
  elements.statusValue.classList.toggle("invalid", state === "invalid");
}

function updateStats() {
  elements.statBlocks.textContent = String(chain.length);
  elements.statTransactions.textContent = String(chain.reduce((total, block) => total + block.transactions.length, 0));
  elements.statDifficulty.textContent = String(difficulty);
  elements.difficultyValue.textContent = String(difficulty);
  elements.hashTarget.textContent = `TARGET · ${"0".repeat(difficulty)}…`;
}

function renderPending() {
  elements.pendingCount.textContent = String(pendingTransactions.length);
  if (pendingTransactions.length === 0) {
    elements.pendingList.innerHTML = '<div class="empty-state">Your pending transactions will appear here.</div>';
    return;
  }

  elements.pendingList.innerHTML = pendingTransactions.map(transaction => `
    <div class="pending-item">
      <span class="pending-route">${escapeHtml(transaction.from)}<span>→</span>${escapeHtml(transaction.to)}</span>
      <span class="pending-amount">${formatAmount(transaction.amount)}</span>
    </div>
  `).join("");
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function renderChain() {
  elements.blockchain.innerHTML = chain.map((block, position) => `
    <div class="block-wrap">
      ${position === 0 ? "" : '<div class="chain-connector" aria-hidden="true">⟶</div>'}
      <article class="block-card ${position === 0 ? "genesis" : ""}">
        <div class="block-top">
          <div><span class="block-title">Block</span> <span class="block-number">#${block.index}</span></div>
          <span class="block-badge">${position === 0 ? "GENESIS" : "MINED"}</span>
        </div>
        <div class="block-time">${escapeHtml(new Date(block.timestamp).toLocaleString())}</div>
        <div class="block-tx-title"><span>TRANSACTIONS</span><span>${block.transactions.length}</span></div>
        <div class="block-tx-list">
          ${block.transactions.length === 0
            ? '<div class="no-tx">No transactions · chain origin</div>'
            : block.transactions.map(transaction => `
              <div class="block-tx">
                <span>${escapeHtml(transaction.from)} → ${escapeHtml(transaction.to)}</span>
                <span class="tx-amount">${formatAmount(transaction.amount)}</span>
              </div>
            `).join("")}
        </div>
        <div class="block-field"><span class="block-field-label">PREVIOUS HASH</span><code>${escapeHtml(block.previousHash)}</code></div>
        <div class="block-field hash-current"><span class="block-field-label">BLOCK HASH</span><code>${escapeHtml(block.hash)}</code></div>
        <div class="block-footer">
          <span><span class="nonce-label">NONCE</span> <span class="nonce-value">${block.nonce.toLocaleString()}</span><br><span class="nonce-label">TARGET</span> <span class="nonce-value">${block.difficulty} zero${block.difficulty === 1 ? "" : "es"}</span></span>
          <button class="tamper-button" type="button" data-tamper="${block.index}" aria-label="Tamper with block ${block.index}">TAMPER</button>
        </div>
      </article>
    </div>
  `).join("");
}

function updateMiningControls() {
  elements.startMining.disabled = mining;
  elements.stopMining.disabled = !mining;
  elements.form.querySelector("button[type='submit']").disabled = mining;
  elements.difficulty.disabled = mining;
}

async function createGenesisBlock() {
  const genesis = {
    index: 0,
    timestamp: new Date().toISOString(),
    transactions: [],
    previousHash: "0".repeat(64),
    nonce: 0,
    difficulty: 0
  };
  genesis.hash = await sha256(blockPayload(genesis));
  chain = [genesis];
  updateStats();
  renderChain();
  setNetworkStatus("Ready", "Waiting for transactions");
}

async function startMining() {
  if (mining) return;
  if (pendingTransactions.length === 0) {
    elements.mineResult.textContent = "Add at least one transaction before mining a block.";
    return;
  }

  mining = true;
  stopRequested = false;
  elements.mineResult.textContent = "";
  elements.validationMessage.hidden = true;
  updateMiningControls();
  setNetworkStatus("Mining", `Searching for ${difficulty} leading zeroes`, "mining");
  elements.miningMessage.textContent = "Searching for a valid nonce…";
  elements.attempts.textContent = "0";
  elements.elapsed.textContent = "0.00s";
  elements.currentNonce.textContent = "0";
  elements.progressPercent.textContent = "0%";
  elements.progressFill.style.width = "0%";
  elements.liveHash.textContent = "Calculating…";
  elements.liveHash.classList.remove("valid-hash");

  const block = {
    index: chain.length,
    timestamp: new Date().toISOString(),
    transactions: pendingTransactions.map(transaction => ({ ...transaction })),
    previousHash: chain[chain.length - 1].hash,
    nonce: 0,
    difficulty
  };
  const target = "0".repeat(difficulty);
  const startTime = performance.now();
  let attempts = 0;
  let found = false;

  miningTimer = window.setInterval(() => {
    elements.elapsed.textContent = `${((performance.now() - startTime) / 1000).toFixed(2)}s`;
  }, 100);

  try {
    while (!stopRequested) {
      const hash = await sha256(blockPayload(block));
      attempts += 1;
      if (attempts === 1 || attempts % 40 === 0 || hash.startsWith(target)) {
        elements.attempts.textContent = attempts.toLocaleString();
        elements.currentNonce.textContent = block.nonce.toLocaleString();
        elements.liveHash.textContent = hash;
        const leadingZeros = (hash.match(/^0*/) || [""])[0].length;
        const progress = hash.startsWith(target) ? 100 : Math.min(94, (leadingZeros / difficulty) * 100);
        elements.progressPercent.textContent = `${Math.round(progress)}%`;
        elements.progressFill.style.width = `${progress}%`;
        await waitForPaint();
      }

      if (hash.startsWith(target)) {
        block.hash = hash;
        found = true;
        break;
      }
      block.nonce += 1;
    }
  } catch (error) {
    elements.mineResult.textContent = `Mining failed: ${error instanceof Error ? error.message : String(error)}`;
    setNetworkStatus("Error", "Could not calculate SHA-256", "invalid");
  } finally {
    window.clearInterval(miningTimer);
    miningTimer = null;
    mining = false;
    updateMiningControls();
  }

  if (found) {
    chain.push(block);
    pendingTransactions = pendingTransactions.slice(block.transactions.length);
    renderChain();
    renderPending();
    updateStats();
    elements.miningMessage.textContent = "Proof of work found!";
    elements.progressPercent.textContent = "100%";
    elements.progressFill.style.width = "100%";
    elements.liveHash.classList.add("valid-hash");
    elements.mineResult.textContent = `Block #${block.index} mined in ${attempts.toLocaleString()} attempt${attempts === 1 ? "" : "s"}.`;
    setNetworkStatus("Ready", `Block #${block.index} added to the chain`);
  } else if (stopRequested) {
    elements.miningMessage.textContent = "Mining stopped";
    elements.mineResult.textContent = `Stopped after ${attempts.toLocaleString()} attempt${attempts === 1 ? "" : "s"}. Your transactions remain pending.`;
    setNetworkStatus("Paused", "Transactions remain in the mempool");
  }
}

async function validateChain() {
  elements.validationMessage.hidden = true;
  const errors = [];

  for (let index = 0; index < chain.length; index += 1) {
    const block = chain[index];
    const calculatedHash = await sha256(blockPayload(block));
    if (calculatedHash !== block.hash) {
      errors.push(`Block #${block.index} hash does not match its contents.`);
    }

    if (index === 0) {
      if (block.previousHash !== "0".repeat(64)) {
        errors.push("The genesis block has an invalid previous-hash marker.");
      }
      continue;
    }

    if (block.previousHash !== chain[index - 1].hash) {
      errors.push(`Block #${block.index} does not link to the previous block.`);
    }
    if (!Number.isInteger(block.difficulty) || block.difficulty < 1 || block.difficulty > MAX_DIFFICULTY) {
      errors.push(`Block #${block.index} has an invalid difficulty setting.`);
    } else if (!calculatedHash.startsWith("0".repeat(block.difficulty))) {
      errors.push(`Block #${block.index} does not meet its difficulty of ${block.difficulty}.`);
    }
  }

  elements.validationMessage.hidden = false;
  if (errors.length === 0) {
    elements.validationMessage.classList.remove("invalid");
    elements.validationMessage.textContent = `✓ Chain is valid. All ${chain.length} block${chain.length === 1 ? "" : "s"} have correct hashes, links, and proof of work.`;
    setNetworkStatus("Valid", "All blocks verified");
  } else {
    elements.validationMessage.classList.add("invalid");
    elements.validationMessage.textContent = `✕ Chain is invalid. ${errors.join(" ")}`;
    setNetworkStatus("Invalid", "Validation found a mismatch", "invalid");
  }
}

function tamperBlock(index) {
  const block = chain.find(candidate => candidate.index === index);
  if (!block) return;

  if (block.transactions.length > 0) {
    const transaction = block.transactions[0];
    transaction.amount = Number((transaction.amount + 1).toFixed(6));
  } else {
    block.timestamp = new Date(Date.parse(block.timestamp) + 1000).toISOString();
  }
  renderChain();
  elements.validationMessage.hidden = true;
  setNetworkStatus("Tampered", `Block #${index} was modified`, "invalid");
}

async function resetBlockchain() {
  if (mining) {
    stopRequested = true;
    while (mining) await waitForPaint();
  }
  pendingTransactions = [];
  difficulty = DEFAULT_DIFFICULTY;
  elements.difficulty.value = String(DEFAULT_DIFFICULTY);
  elements.validationMessage.hidden = true;
  elements.mineResult.textContent = "";
  elements.miningMessage.textContent = "Ready to mine";
  elements.attempts.textContent = "0";
  elements.elapsed.textContent = "0.00s";
  elements.currentNonce.textContent = "—";
  elements.progressPercent.textContent = "0%";
  elements.progressFill.style.width = "0%";
  elements.liveHash.textContent = "Waiting for mining to start";
  elements.liveHash.classList.remove("valid-hash");
  renderPending();
  await createGenesisBlock();
}

elements.form.addEventListener("submit", event => {
  event.preventDefault();
  if (!elements.form.reportValidity()) return;

  const sender = elements.sender.value.trim();
  const receiver = elements.receiver.value.trim();
  const amount = Number(elements.amount.value);
  if (!sender || !receiver || sender.toLowerCase() === receiver.toLowerCase() || !Number.isFinite(amount) || amount <= 0) {
    elements.mineResult.textContent = "Enter two different addresses and an amount greater than zero.";
    return;
  }

  pendingTransactions.push({ from: sender, to: receiver, amount });
  elements.form.reset();
  elements.mineResult.textContent = "";
  renderPending();
  setNetworkStatus("Ready", `${pendingTransactions.length} transaction${pendingTransactions.length === 1 ? "" : "s"} waiting to be mined`);
});

elements.difficulty.addEventListener("input", () => {
  difficulty = Math.min(MAX_DIFFICULTY, Math.max(1, Number(elements.difficulty.value)));
  updateStats();
});

elements.startMining.addEventListener("click", startMining);
elements.stopMining.addEventListener("click", () => {
  stopRequested = true;
  elements.miningMessage.textContent = "Stopping after current hash…";
});
elements.validateChain.addEventListener("click", validateChain);
elements.resetChain.addEventListener("click", resetBlockchain);
elements.blockchain.addEventListener("click", event => {
  const button = event.target.closest("[data-tamper]");
  if (button) tamperBlock(Number(button.dataset.tamper));
});

updateStats();
renderPending();
createGenesisBlock().catch(error => {
  elements.mineResult.textContent = `Unable to initialize the blockchain: ${error instanceof Error ? error.message : String(error)}`;
  setNetworkStatus("Error", "SHA-256 is unavailable in this browser", "invalid");
});
