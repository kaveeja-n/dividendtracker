// Main Application Controller
const App = {
  state: null,
  directory: [],
  activeTab: 'dashboard',
  selectedYear: '2026',
  breakdownMode: 'company',
  yieldRankMode: 'ALL',
  sunburstFocus: null,
  charts: {},

  async init() {
    this.directory = await StorageManager.loadDirectory();
    this.state = await StorageManager.loadState();
    const years = AnalyticsEngine.getYears(this.state.dividends);
    if (!years.includes(this.selectedYear) && years.length > 0) {
      this.selectedYear = years.includes('2026') ? '2026' : years[years.length - 1];
    }

    this.applyTheme(this.state.settings?.theme || 'dark');
    this.bindEvents();
    this.populateSelects();
    this.renderAll();
  },

  applyTheme(theme) {
    document.body.classList.toggle('light-theme', theme === 'light');
    const icon = document.getElementById('themeBtnIcon');
    if (icon) icon.textContent = theme === 'light' ? '🌙' : '☀️';
    if (this.state?.settings) {
      this.state.settings.theme = theme;
      StorageManager.saveState(this.state);
    }
  },

  showToast(msg) {
    const wrap = document.getElementById('toastContainer');
    if (!wrap) return;
    const div = document.createElement('div');
    div.className = 'toast';
    div.textContent = msg;
    wrap.appendChild(div);
    setTimeout(() => div.remove(), 3200);
  },

  bindEvents() {
    document.querySelectorAll('.nav-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-tab').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        this.activeTab = btn.dataset.tab;
        const panel = document.getElementById('tab-' + this.activeTab);
        if (panel) panel.classList.add('active');
        this.renderAll();
      });
    });

    document.getElementById('themeToggleBtn')?.addEventListener('click', () => {
      const next = document.body.classList.contains('light-theme') ? 'dark' : 'light';
      this.applyTheme(next);
      this.renderAll();
    });

    document.getElementById('exportJsonBtn')?.addEventListener('click', () => {
      StorageManager.exportJSON(this.state, this.directory);
      this.showToast('Exported portfolio & dividend backup (.json)');
    });

    document.getElementById('exportCsvBtn')?.addEventListener('click', () => {
      StorageManager.exportCSV(this.state);
      this.showToast('Exported dividend ledger (.csv)');
    });

    const importFileInput = document.getElementById('importFileInput');
    document.getElementById('importBtn')?.addEventListener('click', () => importFileInput?.click());
    importFileInput?.addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = ev => {
        const content = String(ev.target?.result || '');
        if (file.name.toLowerCase().endsWith('.csv')) {
          this.state = StorageManager.importCSVText(content, this.state);
          StorageManager.saveState(this.state);
          this.showToast('Imported CSV dividend rows into LocalStorage');
        } else {
          try {
            const parsed = JSON.parse(content);
            this.state = {
              version: '2.0',
              settings: parsed.settings || this.state.settings,
              holdings: Array.isArray(parsed.holdings) ? parsed.holdings : [],
              dividends: Array.isArray(parsed.dividends) ? parsed.dividends : []
            };
            if (Array.isArray(parsed.customCompanies) && parsed.customCompanies.length > 0) {
              this.directory = parsed.customCompanies;
              StorageManager.saveDirectory(this.directory);
            }
            StorageManager.saveState(this.state);
            this.populateSelects();
            this.showToast('Restored JSON backup into LocalStorage');
          } catch (err) {
            this.showToast('Invalid JSON file');
          }
        }
        this.renderAll();
        importFileInput.value = '';
      };
      reader.readAsText(file);
    });

    document.getElementById('resetSampleBtn')?.addEventListener('click', async () => {
      localStorage.removeItem(STORAGE_KEY);
      this.state = await StorageManager.loadState();
      this.populateSelects();
      this.renderAll();
      this.showToast('Loaded sample CSE dividend portfolio');
    });

    // Breakdown toggle (By Company / By Sector)
    document.querySelectorAll('[data-breakdown]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-breakdown]').forEach(b => b.classList.remove('active'));
        document.querySelectorAll(`[data-breakdown="${btn.dataset.breakdown}"]`).forEach(b => b.classList.add('active'));
        this.breakdownMode = btn.dataset.breakdown;
        this.renderBreakdown();
      });
    });

    // Yield rank filter toggle
    document.querySelectorAll('[data-yield-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-yield-mode]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.yieldRankMode = btn.dataset.yieldMode;
        this.renderYieldRankChart();
      });
    });

    // Sankey DRIP slider
    const dripSlider = document.getElementById('dripSlider');
    dripSlider?.addEventListener('input', () => {
      const pct = Number(dripSlider.value);
      const lbl = document.getElementById('dripRatioLabel');
      if (lbl) lbl.textContent = `${pct}% Reinvested / ${100 - pct}% Spent`;
      const metrics = AnalyticsEngine.computeYearMetrics(this.state, this.directory, this.selectedYear);
      AnalyticsEngine.renderSankey('sankeyChart', metrics, pct / 100);
    });

    // Add / Update Holding Form
    document.getElementById('holdingForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const symbol = document.getElementById('holdSymbol').value;
      const shares = parseFloat(document.getElementById('holdShares').value) || 0;
      const avgCost = parseFloat(document.getElementById('holdCost').value) || 0;
      const targetYield = parseFloat(document.getElementById('holdTargetYield').value) || 8.5;
      const safetyScore = parseFloat(document.getElementById('holdSafety').value) || 80;
      if (!symbol || shares <= 0) return;

      const meta = AnalyticsEngine.getCompanyMeta(symbol, this.directory);
      const idx = this.state.holdings.findIndex(h => h.symbol === symbol);
      const item = {
        symbol,
        sector: meta.sector,
        shares,
        avgCost,
        targetYield,
        histYieldMin: idx >= 0 ? this.state.holdings[idx].histYieldMin : 4.0,
        histYieldMax: idx >= 0 ? this.state.holdings[idx].histYieldMax : 12.0,
        safetyScore,
        streakYears: idx >= 0 ? this.state.holdings[idx].streakYears : 5,
        valuationScore: idx >= 0 ? this.state.holdings[idx].valuationScore : 75
      };
      if (idx >= 0) this.state.holdings[idx] = item;
      else this.state.holdings.push(item);

      StorageManager.saveState(this.state);
      this.renderAll();
      this.showToast(`Saved ${symbol} in portfolio`);
    });

    // Add Dividend Form
    document.getElementById('dividendForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const symbol = document.getElementById('divSymbol').value;
      const exDate = document.getElementById('divExDate').value;
      const payDate = document.getElementById('divPayDate').value;
      const type = document.getElementById('divType').value;
      const dps = parseFloat(document.getElementById('divDps').value) || 0;
      const shares = parseFloat(document.getElementById('divShares').value) || 0;
      const whtRate = parseFloat(document.getElementById('divWht').value) || 0;
      const reinvested = document.getElementById('divReinvested').checked;
      const notes = document.getElementById('divNotes').value.trim();

      if (!symbol || !exDate || dps <= 0 || shares <= 0) return;
      const yr = exDate.slice(0, 4);
      this.state.dividends.unshift({
        id: 'div-' + Date.now(),
        symbol, exDate, payDate, type, dps, shares, whtRate, reinvested, notes
      });
      if (/^\d{4}$/.test(yr)) this.selectedYear = yr;
      StorageManager.saveState(this.state);
      this.renderAll();
      this.showToast(`Logged ${symbol} dividend payout`);
    });

    // Add Company to Directory Form
    document.getElementById('addCompanyForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const sym = document.getElementById('newCompSymbol').value.trim().toUpperCase();
      const name = document.getElementById('newCompName').value.trim();
      const shareType = document.getElementById('newCompType').value;
      const sector = document.getElementById('newCompSector').value;
      const industry = document.getElementById('newCompIndustry').value.trim() || 'General Industrials';
      if (!sym || !name) return;

      const existingIdx = this.directory.findIndex(c => c.symbol === sym);
      const entry = { symbol: sym, name, shareType, sector, industry };
      if (existingIdx >= 0) this.directory[existingIdx] = entry;
      else this.directory.unshift(entry);

      StorageManager.saveDirectory(this.directory);
      this.populateSelects();
      this.renderDirectoryTable();
      this.showToast(`Added/Updated ${sym} in CSE directory`);
      e.target.reset();
    });

    // Directory search & share class filter
    document.getElementById('dirSearchInput')?.addEventListener('input', () => this.renderDirectoryTable());
    document.getElementById('dirShareFilter')?.addEventListener('change', () => this.renderDirectoryTable());
    document.getElementById('radarStockSelect')?.addEventListener('change', () => this.renderRadarChart());
  },

  populateSelects() {
    const holdSel = document.getElementById('holdSymbol');
    const divSel = document.getElementById('divSymbol');
    const radarSel = document.getElementById('radarStockSelect');

    const optionsHtml = this.directory.map(c =>
      `<option value="${c.symbol}">${c.symbol} — ${c.name} (${c.shareType === 'Non-Voting' ? 'Non-Voting .X' : 'Voting .N'})</option>`
    ).join('');

    if (holdSel) holdSel.innerHTML = optionsHtml;
    if (divSel) divSel.innerHTML = optionsHtml;

    if (radarSel) {
      radarSel.innerHTML = this.state.holdings.map(h =>
        `<option value="${h.symbol}">${h.symbol}</option>`
      ).join('');
    }
  },

  renderYearSelector() {
    const wrap = document.getElementById('yearPillsContainer');
    if (!wrap) return;
    const years = AnalyticsEngine.getYears(this.state.dividends);
    wrap.innerHTML = years.map(yr => `
      <button type="button" class="year-pill ${this.selectedYear === yr ? 'active' : ''}" data-yr="${yr}">${yr}</button>
    `).join('') + `<button type="button" class="year-pill ${this.selectedYear === 'ALL' ? 'active' : ''}" data-yr="ALL">All Years</button>`;

    wrap.querySelectorAll('.year-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        this.selectedYear = btn.dataset.yr;
        this.renderAll();
      });
    });
  },

  renderAll() {
    this.renderYearSelector();
    const metrics = AnalyticsEngine.computeYearMetrics(this.state, this.directory, this.selectedYear);
    const fmt = v => 'LKR ' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    // KPIs
    const kpiNet = document.getElementById('kpiNetIncome');
    const kpiGross = document.getElementById('kpiGrossIncome');
    const kpiYoc = document.getElementById('kpiPortfolioYoc');
    const kpiTop = document.getElementById('kpiTopCounter');
    const kpiExtremes = document.getElementById('kpiYieldExtremes');

    if (kpiNet) kpiNet.textContent = fmt(metrics.netTotal);
    if (kpiGross) kpiGross.textContent = `Gross: ${fmt(metrics.grossTotal)} · WHT: ${fmt(metrics.whtTotal)}`;
    if (kpiYoc) kpiYoc.textContent = `${metrics.portfolioYoC.toFixed(2)}%`;
    if (kpiTop) {
      kpiTop.textContent = metrics.topCounter ? `${metrics.topCounter.symbol}` : '—';
      const subTop = document.getElementById('kpiTopCounterSub');
      if (subTop) subTop.textContent = metrics.topCounter ? `${fmt(metrics.topCounter.net)} (${metrics.topCounter.sharePct.toFixed(1)}%)` : 'No payouts logged';
    }

    const rankAll = AnalyticsEngine.computeYieldRanking(this.state, this.directory, 'ALL', 'yoc');
    if (kpiExtremes && rankAll.length > 0) {
      const hi = rankAll[0];
      const lo = rankAll[rankAll.length - 1];
      kpiExtremes.textContent = `${hi.symbol} ${hi.yieldPct}% / ${lo.symbol} ${lo.yieldPct}%`;
    } else if (kpiExtremes) {
      kpiExtremes.textContent = '—';
    }

    this.renderMonthlyChart(metrics);
    this.renderBreakdown();
    this.renderYieldRankChart();
    this.renderHoldingsTable();
    this.renderDividendsTable(metrics.yearDivs);
    this.renderDirectoryTable();

    // Structure & Flow + Comparison charts
    AnalyticsEngine.renderSankey('sankeyChart', metrics);
    AnalyticsEngine.renderSunburst('sunburstChart', metrics, this.sunburstFocus);
    AnalyticsEngine.renderLorenz('lorenzChart', metrics);
    this.renderBubbleChart(metrics);

    AnalyticsEngine.renderBumpChart('bumpChart', this.state, this.directory);
    AnalyticsEngine.renderBulletCharts('bulletChartContainer', this.state, this.directory, this.state.settings?.targetYield || 8.5);
    this.renderRadarChart();
    AnalyticsEngine.renderSmallMultiples('smallMultiplesGrid', this.state);
  },

  toggleSunburstFocus(sectorName) {
    this.sunburstFocus = this.sunburstFocus === sectorName ? null : sectorName;
    const metrics = AnalyticsEngine.computeYearMetrics(this.state, this.directory, this.selectedYear);
    AnalyticsEngine.renderSunburst('sunburstChart', metrics, this.sunburstFocus);
  },

  renderMonthlyChart(metrics) {
    const ctx = document.getElementById('monthlyBarChart');
    if (!ctx) return;
    if (this.charts.monthly) this.charts.monthly.destroy();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    this.charts.monthly = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: months,
        datasets: [{
          label: `Net Dividend (${this.selectedYear}) LKR`,
          data: metrics.monthlyNet,
          backgroundColor: 'rgba(56, 189, 248, 0.72)',
          borderColor: '#38bdf8',
          borderWidth: 1.5,
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 650 },
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: '#94a3b8' } },
          y: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(148,163,184,0.12)' } }
        }
      }
    });
  },

  renderBreakdown() {
    const metrics = AnalyticsEngine.computeYearMetrics(this.state, this.directory, this.selectedYear);
    const isSector = this.breakdownMode === 'sector';
    const items = isSector ? metrics.sectorRows : metrics.companyRows;

    const ctx = document.getElementById('breakdownDoughnutChart');
    if (ctx) {
      if (this.charts.breakdown) this.charts.breakdown.destroy();
      this.charts.breakdown = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: items.map(x => isSector ? x.sector : x.symbol),
          datasets: [{
            data: items.map(x => x.net),
            backgroundColor: AnalyticsEngine.pal,
            borderWidth: 1.5
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '62%',
          animation: { duration: 650 },
          plugins: { legend: { position: 'right', labels: { color: '#94a3b8', boxWidth: 12 } } }
        }
      });
    }

    const tbody = document.getElementById('breakdownTableBody');
    if (!tbody) return;
    if (items.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No dividend entries recorded for this period.</td></tr>';
      return;
    }

    tbody.innerHTML = items.map(row => `
      <tr>
        <td><strong>${isSector ? row.sector : row.symbol}</strong>${!isSector ? `<div style="font-size:0.74rem;color:var(--text-secondary);">${row.name}</div>` : ''}</td>
        <td>LKR ${row.gross.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td style="color:var(--accent-emerald);font-weight:700;">LKR ${row.net.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td>${row.sharePct.toFixed(1)}%</td>
        <td>${row.yocPct > 0 ? row.yocPct.toFixed(2) + '%' : '—'}</td>
      </tr>
    `).join('');
  },

  renderYieldRankChart() {
    const ctx = document.getElementById('yieldRankChart');
    if (!ctx) return;
    if (this.charts.yieldRank) this.charts.yieldRank.destroy();
    const rows = AnalyticsEngine.computeYieldRanking(this.state, this.directory, this.yieldRankMode, 'yoc');

    this.charts.yieldRank = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: rows.map(r => r.symbol),
        datasets: [{
          label: 'Dividend Yield on Cost (%)',
          data: rows.map(r => r.yieldPct),
          backgroundColor: rows.map((r, i) => i === 0 ? '#34d399' : (r.yieldPct < 5 ? '#fb7185' : '#818cf8')),
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 650 },
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: '#94a3b8' }, grid: { display: false } },
          y: { ticks: { color: '#94a3b8', callback: v => v + '%' }, grid: { color: 'rgba(148,163,184,0.12)' } }
        }
      }
    });
  },

  renderBubbleChart(metrics) {
    const ctx = document.getElementById('bubbleMatrixChart');
    if (!ctx) return;
    if (this.charts.bubble) this.charts.bubble.destroy();

    const points = this.state.holdings.map((h, idx) => {
      const cost = (Number(h.shares) || 0) * (Number(h.avgCost) || 0);
      const cRow = metrics.companyRows.find(r => r.symbol === h.symbol);
      const net = cRow ? cRow.net : 0;
      const yld = cost > 0 ? (net / cost) * 100 : 2.5;
      const growth = ((h.streakYears || 5) * 2.1) - 4;
      const safety = Number(h.safetyScore || 78);
      const radius = Math.max(8, Math.min(28, Math.sqrt(Math.max(100, net)) / 18));
      return {
        label: h.symbol,
        x: Number(yld.toFixed(2)),
        y: Number(growth.toFixed(1)),
        r: radius,
        safety,
        bg: safety >= 85 ? 'rgba(52,211,153,0.72)' : (safety >= 75 ? 'rgba(56,189,248,0.72)' : 'rgba(251,191,36,0.72)')
      };
    });

    this.charts.bubble = new Chart(ctx, {
      type: 'bubble',
      data: {
        datasets: [{
          label: 'Holdings (x=Yield %, y=Growth %, size=Income, color=Safety)',
          data: points,
          backgroundColor: points.map(p => p.bg),
          borderColor: '#f8fafc',
          borderWidth: 1
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: '#94a3b8' } },
          tooltip: {
            callbacks: {
              label: c => {
                const raw = c.raw;
                return `${raw.label}: Yield ${raw.x}%, Growth ${raw.y}%, Safety ${raw.safety}/100`;
              }
            }
          }
        },
        scales: {
          x: { title: { display: true, text: 'Dividend Yield (%)', color: '#94a3b8' }, ticks: { color: '#94a3b8' } },
          y: { title: { display: true, text: 'Dividend Growth Score (%)', color: '#94a3b8' }, ticks: { color: '#94a3b8' } }
        }
      }
    });
  },

  renderRadarChart() {
    const ctx = document.getElementById('radarComparisonChart');
    if (!ctx) return;
    if (this.charts.radar) this.charts.radar.destroy();

    const selSym = document.getElementById('radarStockSelect')?.value || this.state.holdings[0]?.symbol;
    const h = this.state.holdings.find(x => x.symbol === selSym) || this.state.holdings[0];
    if (!h) return;

    const cost = (Number(h.shares) || 0) * (Number(h.avgCost) || 0);
    const totalNet = this.state.dividends.filter(d => d.symbol === h.symbol).reduce((s, d) => s + AnalyticsEngine.calcDividendAmounts(d).net, 0);
    const yld = cost > 0 ? Math.min(100, ((totalNet / cost) * 100) * 9) : 50;
    const growth = Math.min(100, (h.streakYears || 5) * 6.5);
    const safety = Number(h.safetyScore || 80);
    const streak = Math.min(100, (h.streakYears || 5) * 6);
    const valuation = Number(h.valuationScore || 75);

    this.charts.radar = new Chart(ctx, {
      type: 'radar',
      data: {
        labels: ['Yield', 'Growth', 'Safety', 'Streak', 'Valuation'],
        datasets: [{
          label: `${h.symbol} Factor Profile (0–100)`,
          data: [yld.toFixed(0), growth.toFixed(0), safety, streak.toFixed(0), valuation],
          backgroundColor: 'rgba(56, 189, 248, 0.25)',
          borderColor: '#38bdf8',
          pointBackgroundColor: '#34d399',
          borderWidth: 2
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          r: {
            min: 0,
            max: 100,
            ticks: { display: false },
            grid: { color: 'rgba(148,163,184,0.2)' },
            angleLines: { color: 'rgba(148,163,184,0.2)' },
            pointLabels: { color: '#94a3b8', font: { weight: 'bold' } }
          }
        },
        plugins: { legend: { labels: { color: '#94a3b8' } } }
      }
    });
  },

  renderHoldingsTable() {
    const tbody = document.getElementById('holdingsTableBody');
    if (!tbody) return;
    if (this.state.holdings.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No holdings in your portfolio yet. Add a CSE stock above.</td></tr>';
      return;
    }

    tbody.innerHTML = this.state.holdings.map(h => {
      const meta = AnalyticsEngine.getCompanyMeta(h.symbol, this.directory);
      const cost = (Number(h.shares) || 0) * (Number(h.avgCost) || 0);
      const netAll = this.state.dividends.filter(d => d.symbol === h.symbol).reduce((s, d) => s + AnalyticsEngine.calcDividendAmounts(d).net, 0);
      const yoc = cost > 0 ? (netAll / cost) * 100 : 0;
      return `
        <tr>
          <td><strong>${h.symbol}</strong><div style="font-size:0.74rem;color:var(--text-secondary);">${meta.name}</div></td>
          <td><span class="badge badge-sector">${meta.sector}</span></td>
          <td>${Number(h.shares).toLocaleString()}</td>
          <td>LKR ${Number(h.avgCost).toFixed(2)}</td>
          <td>LKR ${cost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          <td style="color:var(--accent-emerald);font-weight:700;">${yoc.toFixed(2)}%</td>
          <td>
            <button type="button" class="btn btn-danger btn-sm" onclick="App.removeHolding('${h.symbol}')">Remove</button>
          </td>
        </tr>
      `;
    }).join('');
  },

  removeHolding(symbol) {
    this.state.holdings = this.state.holdings.filter(h => h.symbol !== symbol);
    StorageManager.saveState(this.state);
    this.renderAll();
    this.showToast(`Removed ${symbol} from portfolio`);
  },

  renderDividendsTable(divList) {
    const tbody = document.getElementById('dividendsTableBody');
    if (!tbody) return;
    if (!divList || divList.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-state">No dividend entries for this period.</td></tr>';
      return;
    }

    tbody.innerHTML = divList.map(d => {
      const { gross, wht, net } = AnalyticsEngine.calcDividendAmounts(d);
      return `
        <tr>
          <td>${d.exDate}</td>
          <td><strong>${d.symbol}</strong></td>
          <td>${d.type}</td>
          <td>LKR ${Number(d.dps).toFixed(2)}</td>
          <td>${Number(d.shares).toLocaleString()}</td>
          <td>LKR ${gross.toFixed(2)}</td>
          <td style="color:var(--accent-emerald);font-weight:700;">LKR ${net.toFixed(2)} <span style="font-size:0.72rem;color:var(--text-muted);">(-LKR ${wht.toFixed(2)})</span></td>
          <td><button type="button" class="btn btn-danger btn-sm" onclick="App.deleteDividend('${d.id}')">Delete</button></td>
        </tr>
      `;
    }).join('');
  },

  deleteDividend(id) {
    this.state.dividends = this.state.dividends.filter(d => d.id !== id);
    StorageManager.saveState(this.state);
    this.renderAll();
    this.showToast('Deleted dividend entry');
  },

  renderDirectoryTable() {
    const tbody = document.getElementById('directoryTableBody');
    const countBadge = document.getElementById('directoryCountLabel');
    if (!tbody) return;

    const q = (document.getElementById('dirSearchInput')?.value || '').trim().toLowerCase();
    const shareFilter = document.getElementById('dirShareFilter')?.value || 'ALL';

    const filtered = this.directory.filter(c => {
      const matchesShare = shareFilter === 'ALL' || c.shareType === shareFilter;
      const matchesQ = !q || c.symbol.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.sector.toLowerCase().includes(q);
      return matchesShare && matchesQ;
    });

    if (countBadge) {
      const vCount = this.directory.filter(c => c.shareType === 'Voting').length;
      const nvCount = this.directory.filter(c => c.shareType === 'Non-Voting').length;
      countBadge.textContent = `Showing ${filtered.length} of ${this.directory.length} CSE Companies (${vCount} Voting .N0000 · ${nvCount} Non-Voting .X0000)`;
    }

    const inPortfolioSet = new Set(this.state.holdings.map(h => h.symbol));

    tbody.innerHTML = filtered.slice(0, 120).map(c => {
      const inPort = inPortfolioSet.has(c.symbol);
      const badgeClass = c.shareType === 'Non-Voting' ? 'badge-nonvoting' : 'badge-voting';
      return `
        <tr>
          <td><strong>${c.symbol}</strong></td>
          <td>${c.name}</td>
          <td><span class="badge ${badgeClass}">${c.shareType}</span></td>
          <td>${c.sector}</td>
          <td>
            ${inPort
              ? `<button type="button" class="btn btn-danger btn-sm" onclick="App.removeHolding('${c.symbol}')">Remove from Portfolio</button>`
              : `<button type="button" class="btn btn-success btn-sm" onclick="App.quickAddToPortfolio('${c.symbol}')">+ Add to Portfolio</button>`
            }
          </td>
        </tr>
      `;
    }).join('');
  },

  quickAddToPortfolio(symbol) {
    if (!this.state.holdings.some(h => h.symbol === symbol)) {
      const meta = AnalyticsEngine.getCompanyMeta(symbol, this.directory);
      this.state.holdings.push({
        symbol,
        sector: meta.sector,
        shares: 100,
        avgCost: 50.00,
        targetYield: 8.5,
        histYieldMin: 4.0,
        histYieldMax: 11.0,
        safetyScore: 80,
        streakYears: 6,
        valuationScore: 75
      });
      StorageManager.saveState(this.state);
      this.renderAll();
      this.showToast(`Added ${symbol} to portfolio (100 shares @ LKR 50.00 — edit anytime)`);
    }
  }
};

document.addEventListener('DOMContentLoaded', () => App.init());
