// Analytical Calculations & Chart Rendering Engine
const AnalyticsEngine = {
  pal: ['#38bdf8', '#34d399', '#818cf8', '#fbbf24', '#fb7185', '#c084fc', '#2dd4bf', '#f97316', '#a3e635', '#60a5fa'],

  getYears(dividends) {
    const years = new Set(['2025', '2026', '2027']);
    dividends.forEach(d => {
      const y = (d.exDate || d.payDate || '').slice(0, 4);
      if (/^\d{4}$/.test(y)) years.add(y);
    });
    return Array.from(years).sort();
  },

  calcDividendAmounts(d) {
    const gross = (Number(d.dps) || 0) * (Number(d.shares) || 0);
    const whtRate = Number(d.whtRate ?? 15);
    const wht = gross * (whtRate / 100);
    const net = gross - wht;
    return { gross, wht, net };
  },

  getCompanyMeta(symbol, directory) {
    const found = directory.find(c => c.symbol === symbol);
    if (found) return found;
    return {
      symbol,
      name: symbol,
      shareType: symbol.endsWith('.X0000') ? 'Non-Voting' : 'Voting',
      sector: 'Diversified',
      industry: 'General Industrials'
    };
  },

  computeYearMetrics(state, directory, selectedYear) {
    const yearDivs = state.dividends.filter(d => {
      const y = (d.exDate || d.payDate || '').slice(0, 4);
      return selectedYear === 'ALL' ? true : y === String(selectedYear);
    });

    const holdingMap = {};
    state.holdings.forEach(h => {
      holdingMap[h.symbol] = { ...h };
    });

    const totalCostBasis = state.holdings.reduce((acc, h) => acc + (Number(h.shares) || 0) * (Number(h.avgCost) || 0), 0);

    let grossTotal = 0;
    let whtTotal = 0;
    let netTotal = 0;
    let reinvestedTotal = 0;
    let spentTotal = 0;

    const byCompany = {};
    const bySector = {};
    const monthlyNet = Array(12).fill(0);

    yearDivs.forEach(d => {
      const { gross, wht, net } = this.calcDividendAmounts(d);
      grossTotal += gross;
      whtTotal += wht;
      netTotal += net;
      if (d.reinvested) reinvestedTotal += net;
      else spentTotal += net;

      const meta = this.getCompanyMeta(d.symbol, directory);
      const dt = new Date(d.exDate || d.payDate || Date.now());
      if (!isNaN(dt.getTime())) {
        monthlyNet[dt.getMonth()] += net;
      }

      if (!byCompany[d.symbol]) {
        byCompany[d.symbol] = {
          symbol: d.symbol,
          name: meta.name,
          sector: meta.sector,
          industry: meta.industry,
          shareType: meta.shareType,
          gross: 0,
          wht: 0,
          net: 0,
          count: 0
        };
      }
      byCompany[d.symbol].gross += gross;
      byCompany[d.symbol].wht += wht;
      byCompany[d.symbol].net += net;
      byCompany[d.symbol].count += 1;

      if (!bySector[meta.sector]) {
        bySector[meta.sector] = {
          sector: meta.sector,
          gross: 0,
          wht: 0,
          net: 0,
          costBasis: 0,
          companies: new Set()
        };
      }
      bySector[meta.sector].gross += gross;
      bySector[meta.sector].wht += wht;
      bySector[meta.sector].net += net;
      bySector[meta.sector].companies.add(d.symbol);
    });

    state.holdings.forEach(h => {
      const meta = this.getCompanyMeta(h.symbol, directory);
      const cb = (Number(h.shares) || 0) * (Number(h.avgCost) || 0);
      if (bySector[meta.sector]) {
        bySector[meta.sector].costBasis += cb;
      }
    });

    const companyRows = Object.values(byCompany).map(c => {
      const h = holdingMap[c.symbol];
      const cost = h ? (Number(h.shares) || 0) * (Number(h.avgCost) || 0) : 0;
      const yocPct = cost > 0 ? (c.net / cost) * 100 : 0;
      return {
        ...c,
        costBasis: cost,
        sharePct: netTotal > 0 ? (c.net / netTotal) * 100 : 0,
        yocPct
      };
    }).sort((a, b) => b.net - a.net);

    const sectorRows = Object.values(bySector).map(s => ({
      sector: s.sector,
      companyCount: s.companies.size,
      gross: s.gross,
      wht: s.wht,
      net: s.net,
      costBasis: s.costBasis,
      sharePct: netTotal > 0 ? (s.net / netTotal) * 100 : 0,
      yocPct: s.costBasis > 0 ? (s.net / s.costBasis) * 100 : 0
    })).sort((a, b) => b.net - a.net);

    const portfolioYoC = totalCostBasis > 0 ? (netTotal / totalCostBasis) * 100 : 0;
    const topCounter = companyRows.length > 0 ? companyRows[0] : null;

    return {
      selectedYear,
      yearDivs,
      grossTotal,
      whtTotal,
      netTotal,
      reinvestedTotal,
      spentTotal,
      totalCostBasis,
      portfolioYoC,
      topCounter,
      companyRows,
      sectorRows,
      monthlyNet
    };
  },

  computeYieldRanking(state, directory, mode = 'ALL', metric = 'yoc') {
    const holdingMap = {};
    state.holdings.forEach(h => { holdingMap[h.symbol] = h; });

    const rows = state.holdings.map(h => {
      const meta = this.getCompanyMeta(h.symbol, directory);
      const cost = (Number(h.shares) || 0) * (Number(h.avgCost) || 0);
      const divs = state.dividends.filter(d => d.symbol === h.symbol);
      const totalNet = divs.reduce((s, d) => s + this.calcDividendAmounts(d).net, 0);
      const uniqueYears = new Set(divs.map(d => (d.exDate || '').slice(0, 4)).filter(Boolean));
      const yrCount = Math.max(1, uniqueYears.size);
      const annNet = metric === 'annualized' ? (totalNet / yrCount) : totalNet;
      const yieldPct = cost > 0 ? (annNet / cost) * 100 : 0;
      return {
        symbol: h.symbol,
        name: meta.name,
        sector: meta.sector,
        yieldPct: Number(yieldPct.toFixed(2)),
        netLkr: annNet
      };
    });

    rows.sort((a, b) => b.yieldPct - a.yieldPct);

    if (mode === 'TOP5') return rows.slice(0, 5);
    if (mode === 'LOWEST') return [...rows].sort((a, b) => a.yieldPct - b.yieldPct).slice(0, 5);
    return rows;
  },

  computeGini(values) {
    const clean = values.filter(v => v > 0).sort((a, b) => a - b);
    const n = clean.length;
    if (n === 0) return { gini: 0, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] };
    const total = clean.reduce((a, b) => a + b, 0);
    let cum = 0;
    const points = [{ x: 0, y: 0 }];
    let area = 0;
    let prevX = 0, prevY = 0;

    clean.forEach((val, idx) => {
      cum += val;
      const x = (idx + 1) / n;
      const y = cum / total;
      points.push({ x, y });
      area += ((prevY + y) / 2) * (x - prevX);
      prevX = x;
      prevY = y;
    });

    const gini = Math.max(0, Math.min(1, (0.5 - area) / 0.5));
    return { gini, points };
  },

  showTooltip(evt, html) {
    const tip = document.getElementById('chartTooltip');
    if (!tip) return;
    tip.innerHTML = html;
    tip.classList.add('visible');
    const pad = 14;
    const x = Math.min(window.innerWidth - 260, evt.clientX + pad);
    const y = Math.min(window.innerHeight - 120, evt.clientY + pad);
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  },

  hideTooltip() {
    const tip = document.getElementById('chartTooltip');
    if (tip) tip.classList.remove('visible');
  },

  renderSankey(containerId, metrics, reinvestOverride = null) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const gross = metrics.grossTotal;
    const wht = metrics.whtTotal;
    const net = Math.max(0, metrics.netTotal);
    const reinvest = reinvestOverride !== null ? net * reinvestOverride : metrics.reinvestedTotal;
    const spent = Math.max(0, net - reinvest);

    if (gross <= 0) {
      el.innerHTML = '<div class="empty-state">Log dividend payouts to visualize Gross → Tax → Net → Reinvested vs. Spent cash flow.</div>';
      return;
    }

    const w = 760, h = 320, padY = 34, usableH = h - padY * 2;
    const scale = usableH / gross;
    const hGross = Math.max(10, gross * scale);
    const hWht = Math.max(4, wht * scale);
    const hNet = Math.max(10, net * scale);
    const hReinv = Math.max(4, reinvest * scale);
    const hSpent = Math.max(4, spent * scale);

    const x0 = 40, x1 = 340, x2 = 620, nodeW = 22;
    const yGross = padY;
    const yWht = padY;
    const yNet = padY + hWht + 12;
    const yReinv = padY;
    const ySpent = padY + hReinv + 12;

    const ribbon = (sx, sy, sh, tx, ty, th) => {
      const mx = (sx + tx) / 2;
      return `M ${sx} ${sy} C ${mx} ${sy}, ${mx} ${ty}, ${tx} ${ty} L ${tx} ${ty + th} C ${mx} ${ty + th}, ${mx} ${sy + sh}, ${sx} ${sy + sh} Z`;
    };

    const fmt = v => 'LKR ' + v.toLocaleString('en-US', { maximumFractionDigits: 0 });

    el.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Dividend Flow Sankey Diagram">
        <defs>
          <linearGradient id="gNetGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.45"/>
            <stop offset="100%" stop-color="#34d399" stop-opacity="0.45"/>
          </linearGradient>
        </defs>
        <!-- Ribbons -->
        <path d="${ribbon(x0 + nodeW, yWht, hWht, x1, yWht, hWht)}" fill="rgba(251,113,133,0.35)"
          onmousemove="AnalyticsEngine.showTooltip(event, '<b>Withholding Tax</b><br>${fmt(wht)}')" onmouseleave="AnalyticsEngine.hideTooltip()"/>
        <path d="${ribbon(x0 + nodeW, yGross + hWht, hNet, x1, yNet, hNet)}" fill="url(#gNetGrad)"
          onmousemove="AnalyticsEngine.showTooltip(event, '<b>Net Dividend Income</b><br>${fmt(net)}')" onmouseleave="AnalyticsEngine.hideTooltip()"/>
        <path d="${ribbon(x1 + nodeW, yNet, hReinv, x2, yReinv, hReinv)}" fill="rgba(52,211,153,0.38)"
          onmousemove="AnalyticsEngine.showTooltip(event, '<b>Reinvested (DRIP)</b><br>${fmt(reinvest)}')" onmouseleave="AnalyticsEngine.hideTooltip()"/>
        <path d="${ribbon(x1 + nodeW, yNet + hReinv, hSpent, x2, ySpent, hSpent)}" fill="rgba(129,140,248,0.38)"
          onmousemove="AnalyticsEngine.showTooltip(event, '<b>Spent / Cash Drawn</b><br>${fmt(spent)}')" onmouseleave="AnalyticsEngine.hideTooltip()"/>

        <!-- Animated flow lines -->
        <line x1="${x0 + nodeW + 6}" y1="${yNet + hNet / 2}" x2="${x1 - 6}" y2="${yNet + hNet / 2}" stroke="#34d399" stroke-width="2" class="flow-path-animated" opacity="0.7"/>
        <line x1="${x1 + nodeW + 6}" y1="${yReinv + hReinv / 2}" x2="${x2 - 6}" y2="${yReinv + hReinv / 2}" stroke="#34d399" stroke-width="2" class="flow-path-animated" opacity="0.7"/>

        <!-- Nodes -->
        <rect x="${x0}" y="${yGross}" width="${nodeW}" height="${hGross}" rx="5" fill="#38bdf8"/>
        <rect x="${x1}" y="${yWht}" width="${nodeW}" height="${hWht}" rx="4" fill="#fb7185"/>
        <rect x="${x1}" y="${yNet}" width="${nodeW}" height="${hNet}" rx="5" fill="#34d399"/>
        <rect x="${x2}" y="${yReinv}" width="${nodeW}" height="${hReinv}" rx="5" fill="#10b981"/>
        <rect x="${x2}" y="${ySpent}" width="${nodeW}" height="${hSpent}" rx="5" fill="#818cf8"/>

        <!-- Labels -->
        <text x="${x0}" y="${yGross - 10}" fill="currentColor" font-size="11.5" font-weight="700">Gross: ${fmt(gross)}</text>
        <text x="${x1}" y="${yWht - 8}" fill="#fb7185" font-size="11" font-weight="700">WHT Tax: ${fmt(wht)}</text>
        <text x="${x1 + nodeW + 10}" y="${yNet + 16}" fill="#34d399" font-size="11.5" font-weight="700">Net: ${fmt(net)}</text>
        <text x="${x2 + nodeW + 10}" y="${yReinv + 15}" fill="#34d399" font-size="11" font-weight="700">Reinvested: ${fmt(reinvest)}</text>
        <text x="${x2 + nodeW + 10}" y="${ySpent + 15}" fill="#818cf8" font-size="11" font-weight="700">Spent: ${fmt(spent)}</text>
      </svg>
    `;
  },

  renderSunburst(containerId, metrics, focusSector = null) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const rows = metrics.companyRows.filter(r => r.net > 0);
    if (rows.length === 0) {
      el.innerHTML = '<div class="empty-state">No dividend payouts for the selected period to build the Sector → Industry → Holding Sunburst.</div>';
      return;
    }

    const total = rows.reduce((s, r) => s + r.net, 0);
    const sectors = {};
    rows.forEach(r => {
      if (focusSector && r.sector !== focusSector) return;
      if (!sectors[r.sector]) sectors[r.sector] = { name: r.sector, net: 0, industries: {} };
      sectors[r.sector].net += r.net;
      if (!sectors[r.sector].industries[r.industry]) {
        sectors[r.sector].industries[r.industry] = { name: r.industry, net: 0, items: [] };
      }
      sectors[r.sector].industries[r.industry].net += r.net;
      sectors[r.sector].industries[r.industry].items.push(r);
    });

    const secList = Object.values(sectors);
    const sumActive = secList.reduce((s, x) => s + x.net, 0) || total;

    const polarToCart = (cx, cy, r, angleDeg) => {
      const rad = ((angleDeg - 90) * Math.PI) / 180;
      return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
    };

    const arcPath = (cx, cy, rIn, rOut, a0, a1) => {
      if (Math.abs(a1 - a0) >= 359.99) a1 = a0 + 359.99;
      const large = a1 - a0 > 180 ? 1 : 0;
      const p1 = polarToCart(cx, cy, rOut, a0);
      const p2 = polarToCart(cx, cy, rOut, a1);
      const p3 = polarToCart(cx, cy, rIn, a1);
      const p4 = polarToCart(cx, cy, rIn, a0);
      return `M ${p1.x} ${p1.y} A ${rOut} ${rOut} 0 ${large} 1 ${p2.x} ${p2.y} L ${p3.x} ${p3.y} A ${rIn} ${rIn} 0 ${large} 0 ${p4.x} ${p4.y} Z`;
    };

    const cx = 200, cy = 175;
    let paths = '';
    let curAngle = 0;

    secList.forEach((sec, sIdx) => {
      const sSpan = (sec.net / sumActive) * 360;
      const sColor = this.pal[sIdx % this.pal.length];
      paths += `<path d="${arcPath(cx, cy, 42, 82, curAngle, curAngle + sSpan)}" fill="${sColor}" stroke="#090d16" stroke-width="1.5" style="cursor:pointer;transition:opacity 0.2s"
        onmousemove="AnalyticsEngine.showTooltip(event, '<b>Sector: ${sec.name}</b><br>Net: LKR ${sec.net.toLocaleString('en-US', {maximumFractionDigits:0})}<br><i>Click to zoom/reset</i>')"
        onmouseleave="AnalyticsEngine.hideTooltip()"
        onclick="App.toggleSunburstFocus('${sec.name.replace(/'/g, "\'")}')"/>`;

      let indAngle = curAngle;
      Object.values(sec.industries).forEach((ind, iIdx) => {
        const iSpan = (ind.net / sec.net) * sSpan;
        const iColor = this.pal[(sIdx + iIdx + 2) % this.pal.length];
        paths += `<path d="${arcPath(cx, cy, 85, 122, indAngle, indAngle + iSpan)}" fill="${iColor}" opacity="0.82" stroke="#090d16" stroke-width="1.2"
          onmousemove="AnalyticsEngine.showTooltip(event, '<b>Industry: ${ind.name}</b><br>Net: LKR ${ind.net.toLocaleString('en-US', {maximumFractionDigits:0})}')"
          onmouseleave="AnalyticsEngine.hideTooltip()"/>`;

        let itemAngle = indAngle;
        ind.items.forEach((item, hIdx) => {
          const hSpan = (item.net / ind.net) * iSpan;
          const hColor = this.pal[(sIdx + hIdx + 4) % this.pal.length];
          paths += `<path d="${arcPath(cx, cy, 125, 158, itemAngle, itemAngle + hSpan)}" fill="${hColor}" opacity="0.95" stroke="#090d16" stroke-width="1"
            onmousemove="AnalyticsEngine.showTooltip(event, '<b>${item.symbol}</b> — ${item.name}<br>Net: LKR ${item.net.toLocaleString('en-US', {maximumFractionDigits:0})} (${item.sharePct.toFixed(1)}%)')"
            onmouseleave="AnalyticsEngine.hideTooltip()"/>`;
          itemAngle += hSpan;
        });

        indAngle += iSpan;
      });

      curAngle += sSpan;
    });

    el.innerHTML = `
      <svg viewBox="0 0 400 350" role="img" aria-label="Sector to Industry to Holding Sunburst Chart">
        ${paths}
        <circle cx="${cx}" cy="${cy}" r="39" fill="#111827" stroke="rgba(148,163,184,0.25)"/>
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="#94a3b8" font-size="9" font-weight="700">${focusSector ? 'SECTOR' : 'TOTAL NET'}</text>
        <text x="${cx}" y="${cy + 10}" text-anchor="middle" fill="#34d399" font-size="9.5" font-weight="700">LKR ${Math.round(sumActive).toLocaleString()}</text>
      </svg>
    `;
  },

  renderLorenz(containerId, metrics) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const vals = metrics.companyRows.map(r => r.net);
    const { gini, points } = this.computeGini(vals);
    const w = 440, h = 300, pad = 42, plotW = w - pad * 2, plotH = h - pad * 2;

    const polyPts = points.map(p => `${(pad + p.x * plotW).toFixed(1)},${(pad + (1 - p.y) * plotH).toFixed(1)}`).join(' ');
    const areaPts = `${pad},${pad + plotH} ${polyPts} ${pad + plotW},${pad + plotH}`;

    const badgeText = gini < 0.25 ? 'Balanced Income' : gini < 0.5 ? 'Moderate Concentration' : 'High Concentration';

    el.innerHTML = `
      <div style="width:100%">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span class="badge badge-sector">Gini Coefficient: ${gini.toFixed(3)}</span>
          <span style="font-size:0.78rem;color:var(--text-secondary);font-weight:600;">${badgeText}</span>
        </div>
        <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Lorenz Curve and Gini Coefficient">
          <rect x="${pad}" y="${pad}" width="${plotW}" height="${plotH}" fill="rgba(148,163,184,0.04)" stroke="rgba(148,163,184,0.25)"/>
          <polygon points="${areaPts}" fill="rgba(56,189,248,0.16)"/>
          <line x1="${pad}" y1="${pad + plotH}" x2="${pad + plotW}" y2="${pad}" stroke="#94a3b8" stroke-dasharray="5 5" stroke-width="1.3"/>
          <polyline points="${polyPts}" fill="none" stroke="#38bdf8" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
          <text x="${pad + plotW / 2}" y="${h - 10}" text-anchor="middle" fill="#94a3b8" font-size="10.5">Cumulative Share of Dividend-Paying Holdings</text>
          <text x="14" y="${pad + plotH / 2}" text-anchor="middle" fill="#94a3b8" font-size="10.5" transform="rotate(-90 14 ${pad + plotH / 2})">Cumulative Net Income</text>
        </svg>
      </div>
    `;
  },

  renderBumpChart(containerId, state, directory) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const years = this.getYears(state.dividends);
    const symbols = state.holdings.map(h => h.symbol);
    if (symbols.length === 0 || years.length === 0) {
      el.innerHTML = '<div class="empty-state">Add holdings and multi-year dividend logs to view ranking shifts across years.</div>';
      return;
    }

    const rankByYear = {};
    years.forEach(yr => {
      const m = this.computeYearMetrics(state, directory, yr);
      const sorted = [...symbols].sort((a, b) => {
        const ra = m.companyRows.find(x => x.symbol === a)?.net || 0;
        const rb = m.companyRows.find(x => x.symbol === b)?.net || 0;
        return rb - ra;
      });
      rankByYear[yr] = {};
      sorted.forEach((sym, idx) => { rankByYear[yr][sym] = idx + 1; });
    });

    const w = 700, h = 300, leftPad = 85, rightPad = 70, topPad = 36, botPad = 36;
    const spanW = w - leftPad - rightPad;
    const rowStep = symbols.length > 1 ? (h - topPad - botPad) / (symbols.length - 1) : 0;

    let grid = years.map((yr, i) => {
      const x = leftPad + (years.length > 1 ? (i / (years.length - 1)) * spanW : spanW / 2);
      return `<line x1="${x}" y1="${topPad}" x2="${x}" y2="${h - botPad}" stroke="rgba(148,163,184,0.18)" stroke-dasharray="4 4"/>
              <text x="${x}" y="${topPad - 12}" text-anchor="middle" fill="#94a3b8" font-size="11" font-weight="700">${yr}</text>`;
    }).join('');

    let lines = symbols.map((sym, sIdx) => {
      const color = this.pal[sIdx % this.pal.length];
      const pts = years.map((yr, i) => {
        const x = leftPad + (years.length > 1 ? (i / (years.length - 1)) * spanW : spanW / 2);
        const r = rankByYear[yr][sym] || symbols.length;
        const y = topPad + (r - 1) * rowStep;
        return { x, y, yr, r };
      });
      const dPath = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
      const circles = pts.map(p =>
        `<circle cx="${p.x}" cy="${p.y}" r="6" fill="${color}" stroke="#090d16" stroke-width="1.5"
          onmousemove="AnalyticsEngine.showTooltip(event, '<b>${sym} (${p.yr})</b><br>Income Rank: #${p.r}')"
          onmouseleave="AnalyticsEngine.hideTooltip()"/>`
      ).join('');
      return `
        <path d="${dPath}" fill="none" stroke="${color}" stroke-width="2.6" opacity="0.9"/>
        ${circles}
        <text x="${leftPad - 10}" y="${pts[0].y + 4}" text-anchor="end" fill="${color}" font-size="10.5" font-weight="700">${sym.split('.')[0]}</text>
        <text x="${pts[pts.length - 1].x + 12}" y="${pts[pts.length - 1].y + 4}" text-anchor="start" fill="${color}" font-size="10.5" font-weight="700">#${pts[pts.length - 1].r}</text>
      `;
    }).join('');

    el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Dividend Income Ranking Bump Chart">${grid}${lines}</svg>`;
  },

  renderBulletCharts(containerId, state, directory, globalTargetYield) {
    const el = document.getElementById(containerId);
    if (!el) return;
    if (state.holdings.length === 0) {
      el.innerHTML = '<div class="empty-state">Add holdings to compare current yield against historical range and target yield.</div>';
      return;
    }

    const html = state.holdings.map(h => {
      const cost = (Number(h.shares) || 0) * (Number(h.avgCost) || 0);
      const totalNet = state.dividends.filter(d => d.symbol === h.symbol).reduce((s, d) => s + this.calcDividendAmounts(d).net, 0);
      const curYield = cost > 0 ? (totalNet / cost) * 100 : 0;
      const minY = Number(h.histYieldMin ?? 3);
      const maxY = Number(h.histYieldMax ?? 12);
      const tgtY = Number(h.targetYield ?? globalTargetYield ?? 8.5);
      const scaleMax = Math.max(15, maxY * 1.15, curYield * 1.15, tgtY * 1.15);

      const pct = v => Math.max(0, Math.min(100, (v / scaleMax) * 100));

      return `
        <div class="bullet-row">
          <div class="bullet-top">
            <span><strong>${h.symbol}</strong> <span style="color:var(--text-secondary);">(${h.sector || this.getCompanyMeta(h.symbol, directory).sector})</span></span>
            <span>
              <strong style="color:var(--accent-emerald);">Current: ${curYield.toFixed(2)}%</strong>
              <span style="color:var(--text-muted);margin-left:8px;">Hist: ${minY.toFixed(1)}%–${maxY.toFixed(1)}%</span>
              <span style="color:var(--accent-amber);margin-left:8px;">Target: ${tgtY.toFixed(1)}%</span>
            </span>
          </div>
          <svg viewBox="0 0 600 26" style="width:100%;height:26px;display:block;">
            <rect x="0" y="5" width="600" height="16" rx="4" fill="rgba(148,163,184,0.12)"/>
            <rect x="${pct(minY) * 6}" y="6" width="${Math.max(6, (pct(maxY) - pct(minY)) * 6)}" height="14" rx="3" fill="rgba(129,140,248,0.28)"/>
            <rect x="0" y="9" width="${Math.max(4, pct(curYield) * 6)}" height="8" rx="3" fill="#34d399"/>
            <line x1="${pct(tgtY) * 6}" y1="2" x2="${pct(tgtY) * 6}" y2="24" stroke="#fbbf24" stroke-width="2.5"/>
          </svg>
        </div>
      `;
    }).join('');

    el.innerHTML = html;
  },

  renderSmallMultiples(containerId, state) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const years = this.getYears(state.dividends);
    if (state.holdings.length === 0) {
      el.innerHTML = '<div class="empty-state">Add holdings to see per-stock mini dividend history cards.</div>';
      return;
    }

    const cards = state.holdings.map((h, idx) => {
      const color = this.pal[idx % this.pal.length];
      const byYr = years.map(yr => {
        const net = state.dividends
          .filter(d => d.symbol === h.symbol && (d.exDate || d.payDate || '').startsWith(yr))
          .reduce((s, d) => s + this.calcDividendAmounts(d).net, 0);
        return { yr, net };
      });
      const maxVal = Math.max(1, ...byYr.map(x => x.net));
      const total = byYr.reduce((s, x) => s + x.net, 0);

      const bars = byYr.map((b, bIdx) => {
        const barH = Math.max(3, (b.net / maxVal) * 44);
        const x = 18 + bIdx * 56;
        const y = 54 - barH;
        return `
          <rect x="${x}" y="${y}" width="26" height="${barH}" rx="3" fill="${color}" opacity="0.88"
            onmousemove="AnalyticsEngine.showTooltip(event, '<b>${h.symbol} (${b.yr})</b><br>Net: LKR ${b.net.toLocaleString('en-US', {maximumFractionDigits:0})}')"
            onmouseleave="AnalyticsEngine.hideTooltip()"/>
          <text x="${x + 13}" y="68" text-anchor="middle" fill="#94a3b8" font-size="9.5">${b.yr}</text>
        `;
      }).join('');

      return `
        <div class="mini-card">
          <div class="mini-header">
            <span class="mini-symbol">${h.symbol}</span>
            <span class="mini-total">LKR ${Math.round(total).toLocaleString()}</span>
          </div>
          <svg viewBox="0 0 ${Math.max(160, years.length * 56 + 24)} 74" style="width:100%;height:74px;display:block;">
            ${bars}
          </svg>
        </div>
      `;
    }).join('');

    el.innerHTML = cards;
  }
};
