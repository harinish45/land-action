// LandAction - Master Application Controller
(function() {
  'use strict';

  let cachedParcels = null;

  document.addEventListener('DOMContentLoaded', () => {
    initNavigation();
    initVeritasChat();
    initGlobalSearch();
    initProductModules();

    // Deep link: ?report=<survey> opens Verify My Land directly
    const params = new URLSearchParams(window.location.search);
    if (params.get('report')) {
      navigateTo('sec-verifymyland', false);
    }
  });

  function navigateTo(targetId, scroll = true) {
    if (!targetId) return;
    const subnavBtns = document.querySelectorAll('.product-subnav .nav-tab-btn');
    const sections = document.querySelectorAll('.app-section');

    subnavBtns.forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-target') === targetId);
    });

    sections.forEach(s => {
      if (s.id === targetId) {
        s.classList.add('active');
        if (scroll) s.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        s.classList.remove('active');
      }
    });

    // Trigger safe module redraws without duplicating listeners
    if (targetId === 'sec-pricemap' && window.LandActionPriceMap) {
      window.LandActionPriceMap.refresh ? window.LandActionPriceMap.refresh() : window.LandActionPriceMap.init();
    } else if (targetId === 'sec-buildscope' && window.LandActionBuildScope) {
      window.LandActionBuildScope.calculate();
    } else if (targetId === 'sec-legal' && window.LandActionLegalOpinion) {
      window.LandActionLegalOpinion.refresh ? window.LandActionLegalOpinion.refresh() : window.LandActionLegalOpinion.init();
    } else if (targetId === 'sec-tracker' && window.LandActionTracker) {
      window.LandActionTracker.refresh ? window.LandActionTracker.refresh() : window.LandActionTracker.init();
    } else if (targetId === 'sec-dealroom' && window.LandActionDealRoom) {
      window.LandActionDealRoom.refresh ? window.LandActionDealRoom.refresh() : window.LandActionDealRoom.init();
    } else if (targetId === 'sec-mcp' && window.LandActionMcpTester) {
      window.LandActionMcpTester.refresh ? window.LandActionMcpTester.refresh() : window.LandActionMcpTester.init();
    }
  }

  // Product Navigation
  function initNavigation() {
    const navLinks = document.querySelectorAll('.nav-tab-btn, .mobile-nav-link');

    navLinks.forEach(link => {
      link.addEventListener('click', (e) => {
        const targetId = link.getAttribute('data-target');
        if (!targetId) return;
        e.preventDefault();
        navigateTo(targetId, true);
      });
    });
  }

  // Initialize individual submodules — each guarded so one failing module
  // can never prevent the others from booting.
  function initProductModules() {
    const modules = [
      ['Spatial3D', () => window.LandActionSpatial3D && window.LandActionSpatial3D.init()],
      ['OneMap', () => window.LandActionOneMap && window.LandActionOneMap.init()],
      ['Minis', () => window.MinisEngine && window.MinisEngine.init()],
      ['Verify', () => window.VerifyMyLandEngine && window.VerifyMyLandEngine.init()],
      ['PriceMap', () => window.LandActionPriceMap && window.LandActionPriceMap.init()],
      ['BuildScope', () => window.LandActionBuildScope && window.LandActionBuildScope.init()],
      ['LegalOpinion', () => window.LandActionLegalOpinion && window.LandActionLegalOpinion.init()],
      ['Tracker', () => window.LandActionTracker && window.LandActionTracker.init()],
      ['DealRoom', () => window.LandActionDealRoom && window.LandActionDealRoom.init()],
      ['McpTester', () => window.LandActionMcpTester && window.LandActionMcpTester.init()]
    ];
    for (const [name, boot] of modules) {
      try {
        boot();
      } catch (err) {
        console.error(`[LandAction] ${name} module failed to init:`, err);
      }
    }
  }

  // Veritas AI Chatbot
  function initVeritasChat() {
    const chatInput = document.getElementById('chat-input-text');
    const sendBtn = document.getElementById('chat-send-btn');
    const messagesContainer = document.getElementById('chat-messages-container');
    const quickPrompts = document.querySelectorAll('.chat-quick-prompt');

    if (!chatInput || !sendBtn || !messagesContainer) return;

    const sendMessage = async (text) => {
      const msg = text || chatInput.value.trim();
      if (!msg) return;

      appendChatMessage('user', msg);
      chatInput.value = '';

      const typingId = appendTypingIndicator();

      try {
        const resp = await fetch('/api/v1/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: msg })
        });
        const data = await resp.json();
        removeTypingIndicator(typingId);
        appendChatMessage('assistant', data.reply, data.citations);
      } catch (err) {
        removeTypingIndicator(typingId);
        appendChatMessage('assistant', "I'm experiencing a temporary network error. You can still use the 123 free Minis tools and One Map layers directly!");
      }
    };

    sendBtn.addEventListener('click', () => sendMessage());
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        sendMessage();
      }
    });

    quickPrompts.forEach(p => {
      p.addEventListener('click', () => {
        sendMessage(p.textContent.trim());
      });
    });

    function appendChatMessage(sender, text, citations) {
      const div = document.createElement('div');
      div.className = `chat-bubble ${sender}`;

      const avatar = sender === 'assistant' ? '🛡️' : '👤';
      const name = sender === 'assistant' ? 'Veritas AI' : 'You';

      div.innerHTML = `
        <div class="bubble-header">
          <span class="bubble-avatar">${avatar}</span>
          <span class="bubble-name font-mono">${name}</span>
          <span class="bubble-time">${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
        <div class="bubble-content">${formatChatMarkdown(text)}${Array.isArray(citations) && citations.length ? `<div class="chat-citations"><span class="cite-label">Sources:</span> ` + citations.map(c => `<span class="cite-chip">${escapeHtml(c)}</span>`).join('') + `</div>` : ''}</div>
      `;

      messagesContainer.appendChild(div);
      messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }

    function appendTypingIndicator() {
      const id = 'typing-' + Date.now();
      const div = document.createElement('div');
      div.id = id;
      div.className = 'chat-bubble assistant typing';
      div.innerHTML = `
        <div class="typing-indicator">
          <span></span><span></span><span></span>
        </div>
      `;
      messagesContainer.appendChild(div);
      messagesContainer.scrollTop = messagesContainer.scrollHeight;
      return id;
    }

    function removeTypingIndicator(id) {
      const el = document.getElementById(id);
      if (el) el.remove();
    }

    function escapeHtml(raw) {
      return String(raw ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function formatChatMarkdown(raw) {
      return escapeHtml(raw)
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.*?)\*/g, '<em>$1</em>')
        .replace(/`([^`]+)`/g, '<code class="chat-code">$1</code>')
        .replace(/\n\n/g, '<br/><br/>')
        .replace(/\n- /g, '<br/>• ')
        .replace(/\n/g, '<br/>');
    }
  }

  // Global Search (cached parcels fetch)
  function initGlobalSearch() {
    const searchInput = document.getElementById('global-search-input');
    const searchResults = document.getElementById('global-search-results');

    if (!searchInput || !searchResults) return;

    async function loadParcels() {
      if (cachedParcels) return cachedParcels;
      const resp = await fetch('/data/tn_registers.json');
      const data = await resp.json();
      cachedParcels = data.sample_parcels || [];
      return cachedParcels;
    }

    searchInput.addEventListener('input', async (e) => {
      const q = e.target.value.trim().toLowerCase();
      if (!q) {
        searchResults.classList.remove('active');
        return;
      }

      try {
        const parcels = await loadParcels();
        const matchingParcels = parcels.filter(p =>
          p.survey_number.toLowerCase().includes(q) ||
          p.village.toLowerCase().includes(q) ||
          p.taluk.toLowerCase().includes(q) ||
          p.district.toLowerCase().includes(q)
        ).slice(0, 12);

        if (matchingParcels.length > 0) {
          searchResults.innerHTML = matchingParcels.map(p => {
            const safeSurvey = String(p.survey_number).replace(/'/g, "\\'");
            return `
              <div class="search-result-item" onclick="window.LandActionApp.selectParcel('${safeSurvey}')">
                <span class="sr-tag">Cadastral Survey</span>
                <strong>S.No ${p.survey_number}</strong>
                <div class="text-xs text-muted">${p.village}, ${p.taluk}, ${p.district} • ₹${p.guideline_value.current_rate_sqft}/sqft</div>
              </div>
            `;
          }).join('');
          searchResults.classList.add('active');
        } else {
          const safeQ = q.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          searchResults.innerHTML = `
            <div class="search-result-item no-match">
              <span>No direct parcel match for "${safeQ}". Search by Survey No (e.g., 112/5, 163/2)</span>
            </div>
          `;
          searchResults.classList.add('active');
        }
      } catch (err) {
        console.error('Search error', err);
      }
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.global-search-wrapper')) {
        searchResults.classList.remove('active');
      }
    });
  }

  function syncSelectedParcel(surveyNo, source) {
    if (source !== '3d' && window.LandActionSpatial3D && window.LandActionSpatial3D.selectParcel) {
      window.LandActionSpatial3D.selectParcel(surveyNo, false);
    }
    if (source !== 'onemap' && window.LandActionOneMap && window.LandActionOneMap.selectParcel) {
      window.LandActionOneMap.selectParcel(surveyNo);
    }
    if (source !== 'pricemap' && window.LandActionPriceMap && window.LandActionPriceMap.setParcel) {
      window.LandActionPriceMap.setParcel(surveyNo);
    }
  }

  window.LandActionApp = {
    navigateTo,
    syncSelectedParcel,
    openOneMap: (surveyNo) => {
      syncSelectedParcel(surveyNo, 'app');
      navigateTo('sec-onemap', true);
    },
    openPriceMap: (surveyNo) => {
      syncSelectedParcel(surveyNo, 'app');
      navigateTo('sec-pricemap', true);
    },
    selectParcel: (surveyNo) => {
      const searchResults = document.getElementById('global-search-results');
      if (searchResults) searchResults.classList.remove('active');

      syncSelectedParcel(surveyNo, 'app');

      const verifyInput = document.getElementById('verify-input-survey');
      if (verifyInput) verifyInput.value = surveyNo;

      // Also sync district/taluk inputs if parcel is cached
      if (cachedParcels) {
        const found = cachedParcels.find(p => p.survey_number === surveyNo);
        if (found) {
          const talukEl = document.getElementById('verify-input-taluk');
          const distEl = document.getElementById('verify-input-district');
          const sellerEl = document.getElementById('verify-input-seller');
          if (talukEl) talukEl.value = found.taluk || '';
          if (distEl) distEl.value = found.district || '';
          if (sellerEl) sellerEl.value = found.owners?.[0]?.name || '';
        }
      }

      navigateTo('sec-verifymyland', true);

      const verifyBtn = document.getElementById('verify-run-btn');
      if (verifyBtn) verifyBtn.click();
    }
  };
})();
