
/* Spreadsheet row manuscript sender (one preview per pasted row). Independent of js/app.js. */
(() => {
  'use strict';
  const STORAGE_KEY = 'txtmake.manuscript.columns.v1';
  const $ = (id) => document.getElementById(id);
  const fields = ['orderNo', 'itemName', 'image', 'title', 'content'];
  const defaults = { orderNo: 'D', itemName: 'Q', image: 'AA', title: 'G', content: 'I' };
  // api/manuscript-sync.js 의 ALLOWED_ITEMS·valid()·MAX_SIZE 와 같은 값으로 유지할 것
  const ALLOWED_ITEMS = ['인스타원고포스팅', '스레드원고포스팅', '트위터원고포스팅', '페이스북원고포스팅', '블로그원고포스팅'];
  const LIMITS = { orderNo: 100, title: 1000, content: 50000, attachments: 25, url: 2000, bytes: 128 * 1024 };
  const MAX_ROWS = 50;
  let columns = { ...defaults };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    for (const key of fields) {
      if (typeof saved[key] === 'string' && (/^[A-Z]{1,3}$/.test(saved[key]) || saved[key] === '')) columns[key] = saved[key];
    }
  } catch { /* storage may be disabled */ }

  const columnLabel = index => {
    let result = '';
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
      result = String.fromCharCode(65 + ((n - 1) % 26)) + result;
    }
    return result;
  };
  const columnIndex = label => /^[A-Z]{1,3}$/.test(label) ?
    [...label].reduce((n, char) => n * 26 + char.charCodeAt(0) - 64, 0) - 1 : -1;

  // 탭 구분 텍스트 → 행 배열. 따옴표로 감싼 셀 안의 줄바꿈은 셀 내용으로 유지. 빈 행은 버림.
  function parseTSV(text) {
    const rows = [];
    let row = [], value = '', quoted = false;
    const src = text.replace(/^﻿/, '');
    for (let pos = 0; pos < src.length; pos++) {
      const ch = src[pos];
      if (quoted) {
        if (ch === '"' && src[pos + 1] === '"') { value += '"'; pos++; }
        else if (ch === '"') quoted = false;
        else value += ch;
      } else if (ch === '"' && value === '') quoted = true;
      else if (ch === '\t') { row.push(value); value = ''; }
      else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && src[pos + 1] === '\n') pos++;
        row.push(value); rows.push(row); row = []; value = '';
      } else value += ch;
    }
    if (value !== '' || row.length) { row.push(value); rows.push(row); }
    return { rows: rows.filter(cells => cells.some(cell => cell.trim())), unclosed: quoted };
  }

  let rows = [];
  let entries = [];
  const cellsCount = () => Math.max(29, ...rows.map(cells => cells.length), ...fields.map(key => columnIndex(columns[key]) + 1));
  const getCell = (cells, field) => {
    const index = columnIndex(columns[field]);
    return index < 0 ? '' : (cells[index] ?? '').trim();
  };

  function saveColumns() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(columns)); } catch { /* optional */ }
  }
  function options() {
    const n = Math.min(702, cellsCount());
    const first = rows[0] || [];
    for (const key of fields) {
      const selector = $('ms-col-' + key);
      const current = columns[key];
      selector.replaceChildren();
      selector.add(new Option('— 선택 안 함 —', ''));
      for (let i = 0; i < n; i++) {
        const label = columnLabel(i), preview = (first[i] || '').replace(/\s+/g, ' ').slice(0, 38);
        selector.add(new Option(`${label}열${preview ? ': ' + preview : ''}`, label));
      }
      selector.value = current;
    }
  }
  function splitAttachments(value) {
    const images = [], txt = [];
    for (const address of value.split(/\r?\n/).map(x => x.trim()).filter(Boolean)) {
      let isTxt = false;
      try {
        const url = new URL(address);
        isTxt = url.protocol === 'https:' && /\.txt$/i.test(decodeURIComponent(url.pathname));
      } catch { /* retain unrecognized addresses for existing validation */ }
      (isTxt ? txt : images).push(address);
    }
    return { images, txt };
  }
  function setStatus(target, text, error = false) {
    target.textContent = text;
    target.classList.toggle('err', error);
    target.setAttribute('role', error ? 'alert' : 'status');
  }
  const status = (text, error) => setStatus($('ms-status'), text, error);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  // 칸 아래 "확인필요" 표시 자리. refresh()가 hidden을 켜고 끔.
  function labeled(text, control, full) {
    const label = el('label', full ? 'ms-full' : '', text);
    const need = el('span', 'ms-need err', '확인필요');
    need.hidden = true;
    control.need = need;
    label.append(control, need);
    return label;
  }
  const isZip = address => {
    try { return /\.zip$/i.test(decodeURIComponent(new URL(address).pathname)); }
    catch { return /\.zip(?:[?#].*)?$/i.test(address); }
  };

  // 미리보기 한 개(원고 한 건) 생성. rowNo는 붙여넣은 행 순번(없으면 직접 입력).
  function createEntry(cells, rowNo, count) {
    const root = el('div', 'ms-entry');
    const head = el('h3', '', count > 1 ? `원고 ${rowNo} / ${count}` : '원고');
    const order = el('input', 'ms-order'); order.placeholder = '주문번호 (필수)';
    const item = el('input', 'ms-item'); item.placeholder = '인스타원고포스팅';
    item.setAttribute('list', 'ms-item-values');
    const image = el('textarea', 'ms-image'); image.placeholder = 'https://.../photo.jpg';
    const title = el('input', 'ms-title'); title.placeholder = '원고 제목';
    const content = el('textarea', 'ms-content'); content.placeholder = '원고 본문';
    const grid = el('div', 'ms-preview');
    grid.append(
      labeled('주문번호 ', order), labeled('상품명 ', item),
      labeled('사진파일 주소 (여러 개면 줄마다 하나씩)', image, true),
      labeled('원고제목 ', title, true), labeled('원고내용 ', content, true));
    const send = el('button', 'btn primary ms-send', '원고 서버에 전송');
    send.type = 'button';
    const check = el('span', 'ms-check');
    const bar = el('div', 'row mt-12');
    bar.append(send, check);
    const state = el('div', 'ms-status muted');
    state.setAttribute('role', 'status');
    state.setAttribute('aria-live', 'polite');
    root.append(head, grid, bar, state);

    const entry = { root, order, item, image, title, content, send, check, state, rowNo, sending: false };
    if (cells) {
      order.value = getCell(cells, 'orderNo');
      item.value = getCell(cells, 'itemName');
      const { images, txt } = splitAttachments(getCell(cells, 'image'));
      image.value = images.join('\n');
      title.value = getCell(cells, 'title');
      content.value = txt.length ? txt.join('\n') : getCell(cells, 'content');
      entry.movedTxt = txt.length > 0;
    }
    [order, item, image, title, content].forEach(node => node.addEventListener('input', () => {
      refresh(entry); updateSummary();
    }));
    send.addEventListener('click', () => submit(entry));
    refresh(entry);
    return entry;
  }

  function payloadOf(entry) {
    const { images, txt } = splitAttachments(entry.image.value);
    return {
      txt,
      payload: {
        orderNo: entry.order.value.trim(),
        itemName: entry.item.value.trim(),
        contentItems: [{ title: entry.title.value.trim(), attachment: images, content: entry.content.value.trim() }]
      }
    };
  }
  // 전송 버튼을 막는 문제(상품명·서버 크기 제한). 비어 있음·https 형식 같은 나머지는 전송할 때 안내.
  function blockers(entry) {
    const { payload } = payloadOf(entry);
    const { title, content, attachment } = payload.contentItems[0];
    const list = [];
    if (payload.itemName && !ALLOWED_ITEMS.includes(payload.itemName)) list.push('상품명은 목록의 5가지 중 하나여야 합니다');
    if (payload.orderNo.length > LIMITS.orderNo) list.push(`주문번호 ${payload.orderNo.length}자 (최대 ${LIMITS.orderNo}자)`);
    if (attachment.length > LIMITS.attachments) list.push(`사진 주소 ${attachment.length}개 (최대 ${LIMITS.attachments}개)`);
    if (attachment.some(url => url.length > LIMITS.url)) list.push(`${LIMITS.url}자를 넘는 사진 주소가 있습니다`);
    if (title.length > LIMITS.title) list.push(`제목 ${title.length.toLocaleString()}자 (최대 ${LIMITS.title.toLocaleString()}자)`);
    if (content.length > LIMITS.content) list.push(`본문 ${content.length.toLocaleString()}자 (최대 ${LIMITS.content.toLocaleString()}자)`);
    if (!list.length) {
      const bytes = new TextEncoder().encode(JSON.stringify(payload)).length;
      if (bytes > LIMITS.bytes) list.push(`전송 데이터 ${Math.ceil(bytes / 1024)}KB (최대 ${LIMITS.bytes / 1024}KB) — 본문이나 사진 주소를 줄이세요`);
    }
    return list;
  }
  function refresh(entry) {
    const list = blockers(entry);
    entry.send.disabled = entry.sending || list.length > 0;
    entry.check.textContent = list.join(' · ');
    entry.check.className = 'ms-check ' + (list.length ? 'err' : 'muted');
    entry.item.classList.toggle('ms-bad', !!entry.item.value.trim() && !ALLOWED_ITEMS.includes(entry.item.value.trim()));
    // 확인필요: 주문번호·상품명·제목·내용은 비어 있을 때, 사진 주소는 .zip 주소가 있을 때 (전송은 막지 않음)
    for (const node of [entry.order, entry.item, entry.title, entry.content]) node.need.hidden = !!node.value.trim();
    entry.image.need.hidden = !entry.image.value.split(/\r?\n/).map(x => x.trim()).filter(Boolean).some(isZip);
  }

  function render() {
    const box = $('ms-entries');
    const shown = rows.slice(0, MAX_ROWS);
    entries = shown.length ? shown.map((cells, i) => createEntry(cells, i + 1, shown.length)) : [createEntry(null, 1, 1)];
    box.replaceChildren(...entries.map(entry => entry.root));
    updateSummary();
  }
  function updateSummary() {
    const total = entries.reduce((n, entry) => n + entry.image.value.split(/\r?\n/).filter(x => x.trim()).length, 0);
    const cols = Math.max(0, ...rows.map(cells => cells.length));
    $('ms-summary').textContent = `${rows.length}개 행 · ${cols}개 열 인식 · 이미지 주소 ${total}개 · 전송 전 수정 가능`;
  }

  $('ms-paste').addEventListener('input', () => {
    const result = parseTSV($('ms-paste').value);
    rows = result.rows;
    options(); render();
    const notes = [];
    if (result.unclosed) notes.push('따옴표가 닫히지 않은 데이터입니다. 원본 행을 확인하세요.');
    if (rows.length > MAX_ROWS) notes.push(`${rows.length}개 행 중 앞의 ${MAX_ROWS}개만 미리보기로 만들었습니다.`);
    else if (rows.length > 1) notes.push(`${rows.length}개 행을 원고 ${rows.length}개로 나눴습니다. 원고마다 따로 전송합니다.`);
    if (entries.some(entry => entry.movedTxt)) notes.push('TXT 주소를 원고내용으로 이동했습니다.');
    status(notes.join('\n'), result.unclosed);
  });
  fields.forEach(key => {
    $('ms-col-' + key).addEventListener('change', event => {
      columns[key] = event.target.value;
      saveColumns();
      render();
    });
  });

  $('ms-clear').addEventListener('click', () => {
    $('ms-paste').value = '';
    rows = [];
    options(); render();
    status('입력한 행 데이터를 지웠습니다.');
  });

  async function submit(entry) {
    const { txt, payload } = payloadOf(entry);
    const { orderNo, itemName } = payload;
    const { title, attachment: attachments, content } = payload.contentItems[0];
    const say = (text, error) => setStatus(entry.state, text, error);
    if (txt.length) {
      entry.image.value = attachments.join('\n');
      entry.content.value = txt.join('\n');
      refresh(entry); updateSummary();
      return say('TXT 주소를 원고내용으로 이동했습니다. 확인 후 다시 전송하세요.');
    }
    if (blockers(entry).length) return refresh(entry);
    const password = $('ms-password').value;
    if (!orderNo || !itemName || (!title && !content && !attachments.length)) {
      return say('주문번호·상품명과 원고 데이터 중 하나 이상이 필요합니다.', true);
    }
    if (!password) return say('전송 암호를 입력하세요.', true);
    if (attachments.some(x => !/^https:\/\/\S+$/i.test(x))) {
      return say('이미지 주소는 https:// 로 시작하는 URL이어야 합니다. 여러 개면 줄을 나눠 입력하세요.', true);
    }
    const which = entries.length > 1 ? `원고 ${entry.rowNo} / ${entries.length}\n` : '';
    if (!confirm(`${which}주문번호: ${orderNo}\n상품명: ${itemName}\n사진 ${attachments.length}개, 제목 ${title.length}자, 본문 ${content.length}자\n\n실제 원고 동기화 서버로 전송할까요?`)) return;
    entry.sending = true;
    refresh(entry);
    say('서버에 전송 중입니다…');
    try {
      const response = await fetch('/api/manuscript-sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${password}` },
        body: JSON.stringify(payload), cache: 'no-store'
      });
      const raw = await response.text();
      let data;
      try { data = JSON.parse(raw); } catch { throw new Error(`서버 응답을 해석할 수 없습니다 (HTTP ${response.status}).`); }
      if (!response.ok || data.success !== true) {
        throw new Error(data.message || data.error || `전송 실패 (HTTP ${response.status})`);
      }
      const ids = Array.isArray(data.advertisementIds) ? data.advertisementIds.join(', ') : '';
      say(`동기화 성공${ids ? ' · 광고 ID: ' + ids : ''}${data.updatedCount != null ? ' · 업데이트 ' + data.updatedCount + '개' : ''}`);
    } catch (error) {
      say('전송 실패: ' + (error.message || '네트워크 오류'), true);
    } finally {
      entry.sending = false;
      refresh(entry);
    }
  }

  options();
  render();
})();
