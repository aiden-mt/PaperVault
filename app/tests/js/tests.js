// Test các hàm thuần JS của app, chạy trong Edge / Chrome ẩn (tests/test_app.py mở /__tests__/run.html).
// Kết quả ghi vào <pre id="out"> dạng "RESULT:[{name, ok, error}]" để Python đọc.
const out = document.getElementById('out');
const results = [];
const eq = (got, want, msg = '') => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a !== b) throw new Error(`${msg} cần ${b}, nhận ${a}`);
};
const ok = (v, msg = 'điều kiện sai') => { if (!v) throw new Error(msg); };
async function test(name, fn) {
  try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e?.stack || e) }); }
}

try {
  const srsMod = await import('/js/srs.js');
  const { schedule, srsOf } = srsMod;
  const { eventsToIcs, parseIcs } = await import('/js/ics.js');
  const { setFeedData, allEvents, ownEvents, catOf, loadEvents } = await import('/js/calendar.js');
  const { feedEventsFrom } = await import('/js/calfeeds.js');
  const { lineDiff, subtreeList, treeMarkdownFiles } = await import('/js/notebook-export.js');
  const { locate, locateAfter } = await import('/js/notebook-inline-ai.js');
  const { citesToLinks } = await import('/js/notebook-save.js');
  const { parseCslJson, parseReferences } = await import('/js/bib.js');
  const { loadPages, savePage, newPage, pageById } = await import('/js/notebook.js');
  const { budgetGate, invalidateCost } = await import('/js/budget.js');

  await test('srs: thẻ mới chấm Nhớ → 1 ngày, Dễ → 4 ngày, Quên tăng lapses', () => {
    const a = schedule(null, 2, '2026-01-10');
    eq([a.interval, a.reps, a.due], [1, 1, '2026-01-11']);
    const b = schedule(a, 2, '2026-01-11');
    eq([b.interval, b.due], [3, '2026-01-14']);
    eq(schedule(null, 3, '2026-01-10').interval, 4);
    const c = schedule(b, 0, '2026-01-14');
    eq([c.interval, c.lapses, c.reps], [0, 1, 0]);
    ok(c.ease < b.ease, 'ease phải giảm khi quên');
    eq(srsOf({ known: true, knownAt: '2026-01-01T00:00:00Z' }).interval, 21);
  });

  await test('srs: chấm lại thẻ chưa tới hạn không đẩy lịch đi xa, Quên vẫn học lại', () => {
    let s = schedule(null, 3, '2026-01-10');
    eq([s.interval, s.due], [4, '2026-01-14']);
    for (let i = 0; i < 10; i++) s = schedule(s, 3, '2026-01-10'); // bấm Dễ liên tục cùng ngày (lỗi cũ: lên 10 năm)
    eq([s.interval, s.due, s.early], [4, '2026-01-14', true]);
    const q = schedule(s, 0, '2026-01-10');
    eq([q.interval, q.lapses, !!q.early], [0, 1, false]);
    const cfg = { newPerDay: 5, goodFirst: 2, easyFirst: 7, startEase: 2.5, maxInterval: 30 };
    eq(schedule(null, 2, '2026-01-10', cfg).interval, 2);
    eq(schedule(null, 3, '2026-01-10', cfg).interval, 7);
    eq(schedule({ due: '2026-01-10', interval: 25, ease: 2.5, reps: 5, lapses: 0, firstAt: '2025-10-01', lastAt: '2025-12-16' }, 2, '2026-01-10', cfg).interval, 30, 'không vượt khoảng tối đa');
  });

  await test('srs: sửa lịch ôn bị nhân lên do chấm lặp', () => {
    const { repairSrs } = srsMod;
    const bad = { srs: { due: '2036-01-10', interval: 3650, ease: 4, reps: 12, lapses: 0, firstAt: '2026-01-10', lastAt: '2026-01-10' } };
    const f = repairSrs(bad, { newPerDay: 20, goodFirst: 1, easyFirst: 4, startEase: 2.5, maxInterval: 365 });
    eq([f.interval, f.due, f.ease <= 2.8, f.reps <= 2], [4, '2026-01-14', true, true]);
    eq(repairSrs({ srs: { due: '2026-01-13', interval: 3, ease: 2.5, reps: 2, firstAt: '2026-01-09', lastAt: '2026-01-10' } }), null, 'lịch hợp lệ thì giữ nguyên');
  });

  await test('ics: xuất rồi đọc lại giữ tên, giờ, lặp, nhắc, loại', () => {
    const ev = { id: 'e1', title: 'Họp nhóm, đọc; bài A', date: '2026-10-23', start: '09:00', end: '10:30', repeat: 'weekly', until: '2026-12-01', remind: '15', cat: 'meet', notes: 'dòng 1\ndòng 2' };
    const day = { id: 'e2', title: 'Deadline CVPR', date: '2026-11-14', start: '', end: '', repeat: 'none', cat: 'deadline' };
    const { events } = parseIcs(eventsToIcs([ev, day]));
    eq(events.length, 2);
    const a = events.find((x) => x.icsUid === 'e1@papervault');
    eq([a.title, a.date, a.start, a.end, a.repeat, a.until, String(a.remind), a.cat, a.notes], [ev.title, ev.date, '09:00', '10:30', 'weekly', '2026-12-01', '15', 'meet', 'dòng 1\ndòng 2']);
    const b = events.find((x) => x.icsUid === 'e2@papervault');
    eq([b.date, b.start, b.cat], ['2026-11-14', '', 'deadline']);
  });

  await test('ics: sự kiện huỷ bị bỏ, lặp phức tạp chỉ lấy lần đầu', () => {
    const txt = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:x1', 'DTSTART;VALUE=DATE:20261201', 'SUMMARY:Bị huỷ', 'STATUS:CANCELLED', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:x2', 'DTSTART:20261202T020000Z', 'DTEND:20261202T030000Z', 'SUMMARY:Seminar', 'RRULE:FREQ=WEEKLY;INTERVAL=2', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const { events } = parseIcs(txt);
    eq(events.length, 1);
    eq(events[0].repeat, 'none');
    ok(/INTERVAL=2/.test(events[0].notes), 'phải ghi chú quy tắc lặp không hỗ trợ');
  });

  await test('lịch đăng ký: sự kiện chỉ đọc, có loại riêng, bỏ sự kiện quá cũ', async () => {
    await loadEvents(true);
    const txt = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:g1@google.com', 'DTSTART;VALUE=DATE:20991001', 'SUMMARY:Hội nghị', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:g2@google.com', 'DTSTART;VALUE=DATE:20100101', 'SUMMARY:Rất cũ', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const evs = feedEventsFrom(txt, { id: 'cfX' });
    eq(evs.length, 1);
    eq([evs[0].feed, evs[0].cat, evs[0].remind], ['cfX', 'feed:cfX', '']);
    ok(/^fd_cfX_g1_google\.com_2099-10-01$/.test(evs[0].id), `id lạ: ${evs[0].id}`);
    const own = ownEvents().length;
    setFeedData([['feed:cfX', 'Lịch Google', '#123456']], evs);
    eq(allEvents().length, own + 1);
    eq(ownEvents().length, own);
    eq(catOf('feed:cfX'), ['feed:cfX', 'Lịch Google', '#123456']);
    eq(catOf('khong-co')[0], 'other');
    setFeedData([], []);
    eq(allEvents().length, own);
  });

  await test('âm lịch: Tết các năm, tháng nhuận, can chi, ngày lễ', async () => {
    const { lunarOf, yearName, yearAnimal, dayName, holidaysOf, monthLabel } = await import('/js/lunar.js');
    const l = (s) => { const x = lunarOf(s); return [x.day, x.month, x.year, x.leap]; };
    eq(l('2024-02-10'), [1, 1, 2024, false], 'Tết Giáp Thìn');
    eq(l('2025-01-29'), [1, 1, 2025, false], 'Tết Ất Tỵ');
    eq(l('2026-02-17'), [1, 1, 2026, false], 'Tết Bính Ngọ');
    eq(l('2026-02-16')[0] >= 29 && l('2026-02-16')[1] === 12, true, 'hôm trước Tết là cuối tháng Chạp');
    eq(l('2023-03-22'), [1, 2, 2023, true], 'tháng Hai nhuận 2023');
    eq(l('2025-07-25'), [1, 6, 2025, true], 'tháng Sáu nhuận 2025');
    eq(monthLabel(lunarOf('2023-03-22')), 'tháng Hai nhuận');
    eq([yearName(2012), yearName(2024), yearName(2026)], ['Nhâm Thìn', 'Giáp Thìn', 'Bính Ngọ']);
    eq(yearAnimal(2026).name, 'Ngựa');
    eq(dayName(lunarOf('2024-02-10').jd), 'Giáp Thìn', 'mùng 1 Tết 2024 là ngày Giáp Thìn');
    eq(holidaysOf('2026-02-16').map((h) => h.name), ['Giao thừa (29 Tết)'], 'tháng Chạp 2025 thiếu: giao thừa là 29 Tết');
    eq(holidaysOf('2025-01-28').map((h) => h.name), ['Giao thừa (29 Tết)']);
    eq(holidaysOf('2026-02-17').map((h) => [h.name, h.off]), [['Tết Nguyên đán', true]]);
    eq(holidaysOf('2026-09-02').map((h) => h.name), ['Quốc khánh']);
    ok(holidaysOf('2026-09-25').some((h) => h.name === 'Tết Trung thu'), 'Trung thu 2026 là 25/9');
    eq(holidaysOf('2023-04-05').filter((h) => h.lunar).length, 0, 'không lấy ngày lễ âm trong tháng nhuận');
  });

  await test('Chat: độ dài câu trả lời co giãn theo câu hỏi hoặc theo lựa chọn', async () => {
    const { buildChatSystem, buildAskSystem, CHAT_LENGTHS } = await import('/js/prompts.js');
    eq(CHAT_LENGTHS.map((x) => x[0]), ['', 'short', 'long']);
    ok(buildChatSystem({}).includes('vừa đủ cho đúng câu hỏi'), 'mặc định tự co giãn');
    ok(buildChatSystem({}, { length: 'short' }).includes('NGẮN GỌN'));
    ok(buildChatSystem({}, { length: 'long' }).includes('CHI TIẾT'));
    ok(buildAskSystem({ chatLength: 'short' }).includes('NGẮN GỌN'), 'tab Hỏi đáp theo cùng lựa chọn');
    ok(!buildAskSystem({}).includes('Trả lời ngắn gọn, có cấu trúc'), 'bỏ quy tắc ép ngắn cũ');
  });

  await test('Chat: ngữ cảnh kèm theo từ Hướng nghiên cứu, mạng trích dẫn, câu tô, bài giảng, hỏi đáp', async () => {
    const cx = await import('/js/chatctx.js');
    const { store } = await import('/js/store.js');
    const lib = { id: 'p_lib', title: 'Visual Instruction Tuning', arxivId: '2304.08485' };
    store.papers = [lib];
    const p = {
      id: 'p_main', title: 'Main paper',
      researchMap: {
        at: '2026-10-01T00:00:00Z',
        papers: [
          { id: 'R1', relation: 'ref', title: 'Old tool', citations: 50, roleText: 'dùng làm công cụ' },
          { id: 'C1', relation: 'cit', title: 'Visual Instruction Tuning', arxiv: '2304.08485', citations: 900, influential: true },
          { id: 'S1', relation: 'pin', title: 'Pinned one', pinned: true },
        ],
        data: {
          overview: 'P kế thừa [R1] và được [C1] mở rộng.',
          comparison: [{ paper: 'R1', relation: 'tool', method: 'Adam' }, { paper: 'C1', relation: 'extends', method: 'instruction tuning', difference: 'dữ liệu GPT-4' }, { paper: 'S1', relation: 'related' }],
          gaps: [{ gap: 'Thiếu đánh giá đa ngôn ngữ', status: 'open', papers: ['C1'] }],
          directions: [{ title: 'VQA tiếng Việt', idea: 'Tạo dữ liệu', gap_ids: ['G1'], builds_on: ['C1'] }],
        },
      },
      pdfMarks: [{ auto: true, kind: 'evidence', page: 3, text: 'accuracy improves by 4.2', why: 'kết quả chính' }, { text: 'câu tôi tô', page: 5 }],
      lecture: { sections: { intro: { lead: 'Giới thiệu' } } },
      qa: [{ q: 'Dataset nào?', a: 'VQAv2 và GQA.' }],
    };
    const net = cx.networkOf(p);
    eq(net.map((x) => x.code), ['S1', 'C1', 'R1'], 'bài ghim trước, rồi mở rộng, công cụ cuối');
    eq(net.find((x) => x.code === 'C1').lib?.id, 'p_lib', 'nhận ra bài có trong thư viện theo arXiv');
    const ctx = cx.ctxOf({});
    const block = cx.extraBlock(p, 'P2', ctx);
    ok(block.includes('[P2.R1]') && block.includes('[P2.C1]'), 'đổi mã bài sang mã theo paper trong hội thoại');
    ok(block.includes('Khoảng trống G1') && !block.includes('P2.G1'), 'G1 là khoảng trống, không đổi mã');
    ok(block.includes('<citation_network paper="P2">') && block.includes('có trong thư viện'), 'mạng trích dẫn ghi bài có trong thư viện');
    ok(block.includes('<pdf_highlights') && block.includes('vì: kết quả chính'), 'câu AI tô kèm lý do');
    const off = cx.extraBlock(p, 'P2', { ...ctx, network: false, research: false, marks: false });
    eq(off.includes('citation_network') || off.includes('research_directions') || off.includes('pdf_highlights'), false, 'tắt thì không gửi');
    eq(cx.retrievalDocs(p, ctx).map((d) => d.src).includes('hỏi đáp trước'), true);
    eq(cx.librarySuggestions({ paperIds: ['p_main'] }, [{ p, label: 'P2' }]).map((s) => [s.p.id, s.via]), [['p_lib', 'P2.C1']]);
    eq(cx.relatedByCode([{ p, label: 'P2' }], 'P2.C1')?.title, 'Visual Instruction Tuning');
    // "Có gì mới" đánh số C riêng: đổi sang W để không trùng C của Hướng nghiên cứu
    p.whatsNew = { at: '2026-10-01T00:00:00Z', total: 2, papers: [{ id: 'C1', title: 'WN paper one' }, { id: 'C2', title: 'Semi-Supervised Implicit Augmentation' }], data: { overview: 'Bài [C2] cải tiến P.', extensions: [{ direction: 'Tăng cường', detail: 'x', papers: ['C2'] }] } };
    const wb = cx.extraBlock(p, 'P2', ctx);
    ok(wb.includes('[P2.W2]') && !/<whats_new[^]*\[P2\.C2\][^]*<\/whats_new>/.test(wb), 'mã của Có gì mới thành W');
    eq(cx.relatedByCode([{ p, label: 'P2' }], 'P2.W2')?.title, 'Semi-Supervised Implicit Augmentation');
    eq(cx.relatedByCode([{ p, label: 'P2' }], 'P2.C1')?.title, 'Visual Instruction Tuning', 'C1 vẫn là bài của Hướng nghiên cứu');
    delete p.whatsNew;
    const ents = cx.relatedEntries([{ p, label: 'P2' }]);
    eq(ents.map((x) => [x.id, x.relation, x.mainId]), [['P2.S1', '', 'p_main'], ['P2.C1', 'cit', 'p_main'], ['P2.R1', 'ref', 'p_main']], 'thẻ chi tiết: mã theo hội thoại, bài ghim không ghi chiều dẫn');
    store.papers = [];
  });

  await test('Công thức: bỏ ký tự điều khiển vô hình model trả về', async () => {
    const { parseLooseJson } = await import('/js/util.js');
    const { renderMath } = await import('/js/richtext.js');
    const j = parseLooseJson('{"a": "tập $\\u007f\\\\{I, Q\\\\}$", "b": ["x\\u0007y", "z\\u007fw"]}');
    eq([j.a, j.b], ['tập $\\{I, Q\\}$', ['xy', 'zw']]);
    ok(!/katex-error/.test(renderMath('\u007f\\{I, Q, A\\} \\cup \u007f\\{I, Q\', A\\}')), 'công thức có DEL vẫn dựng được');
  });

  await test('Chat: thư viện là nguồn ưu tiên, tra Semantic Scholar khi hỏi tìm paper', async () => {
    const cx = await import('/js/chatctx.js');
    const { buildChatSystem } = await import('/js/prompts.js');
    const q = 'Tìm các paper kế thừa/cải tiến trực tiếp SelTDA mới nhất (2025-2026), ưu tiên VIGC, Triangular Consistency';
    eq(cx.wantsSearch(q, 'auto'), true);
    eq(cx.wantsSearch('Paper này dùng loss gì?', 'auto'), true, '"paper" cũng là câu hỏi về tài liệu');
    eq(cx.wantsSearch('Giải thích công thức (3)', 'auto'), false);
    eq(cx.wantsSearch('Giải thích công thức (3)', 'web'), true);
    eq(cx.wantsSearch('liệt kê các hướng', 'auto'), true, 'từ có dấu tiếng Việt');
    eq(cx.wantsSearch(q, 'open'), false);
    eq(cx.namedTerms(q).sort(), ['SelTDA', 'Triangular Consistency', 'VIGC'].sort());
    eq(cx.yearRange(q), '2025-2026');
    eq(cx.yearRange('bài mới nhất về VQA', new Date(2026, 9, 24)), '2025-');
    eq(cx.yearRange('so sánh hai bài'), '');
    const open = buildChatSystem({}, { scope: 'auto' });
    ok(open.includes('KHÔNG giới hạn phạm vi') && open.includes('(ngoài thư viện)') && open.includes('[T1]'), 'mở rộng ra ngoài thư viện');
    ok(buildChatSystem({}, { scope: 'strict' }).includes('Chỉ dựa trên tài liệu'), 'chế độ chỉ thư viện');
    eq(cx.webBlock({ items: [], queries: [] }), '');
    ok(cx.webBlock({ items: [{ code: 'T1', title: 'VIGC', date: '2023', tldr: 'x', inLib: '' }], queries: ['VIGC'] }).includes('[T1] VIGC'));
  });

  await test('Hình trong câu trả lời: dò vùng hình / bảng, chèn theo mã, biểu đồ, in đậm có công thức', async () => {
    const fg = await import('/js/figures.js');
    const vz = await import('/js/visuals.js');
    const { mdToHtml } = await import('/js/ui.js');
    // Trang mẫu (toạ độ 0..1): đoạn thân bài, bảng ở trên chú thích Table 1, rồi biểu đồ ở trên chú thích Figure 2, rồi thân bài.
    const body = (y) => ({ str: 'This is a long line of body text that spans the whole column width of the page here.', x: 0.06, y, w: 0.88, h: 0.014 });
    const it = (str, x, y, w) => ({ str, x, y, w, h: 0.014 });
    const page = { items: [
      body(0.06), body(0.08),
      it('Method', 0.2, 0.12, 0.08), it('Acc', 0.5, 0.12, 0.04), it('Ours', 0.2, 0.14, 0.05), it('85.1', 0.5, 0.14, 0.04),
      it('Table 1: Comparison with state of the art.', 0.3, 0.30, 0.4),
      it('80', 0.1, 0.34, 0.02), it('ViT', 0.3, 0.45, 0.03),
      it('Figure 2: Breakdown of performance.', 0.32, 0.55, 0.36),
      body(0.60), body(0.62),
    ] };
    const found = fg.findFigures(page);
    const t1 = found.find((f) => f.kind === 'table' && f.num === '1');
    const f2 = found.find((f) => f.kind === 'figure' && f.num === '2');
    ok(t1 && f2, `tìm được Table 1 và Figure 2: ${JSON.stringify(found.map((f) => f.kind + f.num))}`);
    ok(t1.box[1] < 0.12 && t1.box[1] + t1.box[3] <= 0.32, `bảng có chú thích ở dưới: vùng phía trên chú thích (${t1.box.map((v) => v.toFixed(2))})`);
    ok(f2.box[1] >= 0.30 && f2.box[1] + f2.box[3] <= 0.58, `hình: vùng giữa chú thích bảng và chú thích hình (${f2.box.map((v) => v.toFixed(2))})`);
    // Chọn hình gửi kèm cho model đọc
    const figs = [{ code: 'F1', caption: 'Figure 1: Model overview of the architecture', page: 2, url: '/x1.png', label: 'Figure 1' }, { code: 'B2', caption: 'Table 2: Results on VQAv2', page: 6, url: '/x2.png', label: 'Table 2' }];
    eq(fg.pickFigures(figs, 'Giải thích bảng 2').map((x) => x.code), ['B2']);
    eq(fg.pickFigures(figs, 'Kiến trúc mô hình thế nào?').map((x) => x.code), ['F1']);
    eq(fg.pickFigures(figs, 'Loss là gì?'), []);
    ok(fg.figureListText(figs, 'P1.').startsWith('[P1.F1] Figure 1 (tr. 2): Model overview'));
    // Chèn hình theo mã: đứng riêng thì hiện ảnh, trong câu thì thành nút và gom xuống cuối
    const res = (code) => { const f = figs.find((x) => `P1.${x.code}` === code); return f ? { fig: f, paperId: 'p1', tag: code } : null; };
    const h1 = vz.linkFigures('<p>Xem:</p><p>[P1.F1]</p><p>Kết quả ở [P1.B2] và [P1.F9].</p>', res);
    ok(/<figure class="viz-fig" data-fig="P1.F1">/.test(h1) && /data-fig-go="P1.B2"/.test(h1) && /viz-gallery[\s\S]*data-fig="P1.B2"/.test(h1), 'ảnh tại chỗ + nút + gom cuối');
    ok(h1.includes('[P1.F9]'), 'mã không có thì giữ nguyên');
    ok(/tab=pdf&amp;page=2|tab=pdf&page=2/.test(h1), 'có link mở đúng trang PDF');
    // Biểu đồ
    const svg = vz.chartSvg({ type: 'bar', title: 'Acc', unit: '%', labels: ['A', 'B'], series: [{ name: 'x', data: [80, '85.5%'] }] });
    ok(svg.startsWith('<svg') && (svg.match(/<rect /g) || []).length >= 2, 'biểu đồ cột');
    let bad = null; try { vz.chartSvg({ labels: [], series: [] }); } catch (e) { bad = e; }
    ok(bad, 'dữ liệu rỗng thì báo lỗi');
    // Khối code giữ tên ngôn ngữ; in đậm bao quanh công thức
    ok(mdToHtml('```mermaid\nflowchart LR\nA-->B\n```').includes('<pre data-lang="mermaid">'));
    const bold = mdToHtml('chọn **top-$K$ weight trong từng row**, xong');
    ok(/<b>top-.*(katex|\$K\$).*weight trong từng row<\/b>/.test(bold) && !bold.includes('**'), `in đậm có công thức: ${bold.slice(0, 120)}`);
  });

  await test('lineDiff: so sánh theo dòng', () => {
    eq(lineDiff('a\nb\nc', 'a\nc\nd').map((x) => x.t + x.s), ['=a', '-b', '=c', '+d']);
    eq(lineDiff('', 'x').map((x) => x.t + x.s), ['-', '+x']);
  });

  await test('locate / locateAfter: tìm lại đoạn đã chọn sau khi trang đổi', () => {
    const s = 'mot hai ba hai bon';
    eq(locate(s, 'hai', 11), 11);
    eq(locate(s, 'hai', 0), 4);
    eq(locate(s, 'khong', 0), -1);
    eq(locateAfter(s, 'ba ', 11), 11);
    eq(locateAfter('xx ba yy', 'ba ', 0), 6);
    eq(locateAfter(s, 'zzz', 3), s.length);
  });

  await test('citesToLinks: [P1, P2] thành liên kết paper', () => {
    const m = new Map([['P1', 'p_1'], ['P3', 'p_3']]);
    eq(citesToLinks('theo [P1, P2] và [P3]', m), 'theo [[@p_1]] [P2] và [[@p_3]]');
    eq(citesToLinks('không đổi [P1]', new Map()), 'không đổi [P1]');
  });

  await test('CSL JSON và BibTeX: đọc tên, tác giả, năm, DOI, arXiv', () => {
    const csl = JSON.stringify([{ id: 'a', type: 'article-journal', title: 'Deep Residual Learning', author: [{ given: 'Kaiming', family: 'He' }, { literal: 'MSRA' }],
      issued: { 'date-parts': [[2016, 6]] }, 'container-title': 'CVPR', DOI: 'https://doi.org/10.1109/CVPR.2016.90', keyword: 'resnet, cnn' }, { id: 'b' }]);
    const r = parseReferences(csl, 'lib.json');
    eq(r.length, 1);
    eq([r[0].title, r[0].authors, r[0].year, r[0].venue, r[0].doi, r[0].keywords], ['Deep Residual Learning', ['Kaiming He', 'MSRA'], '2016', 'CVPR', '10.1109/CVPR.2016.90', ['resnet', 'cnn']]);
    eq(parseCslJson('không phải json'), []);
    const bib = parseReferences('@article{vaswani17, title={Attention Is All You Need}, author={Vaswani, Ashish and Shazeer, Noam}, year={2017}, eprint={1706.03762}}');
    eq([bib[0].title, bib[0].year, bib[0].arxivId], ['Attention Is All You Need', '2017', '1706.03762']);
  });

  await test('Xuất cả nhánh ra Markdown: cây thư mục, tên file an toàn, liên kết và ảnh', async () => {
    const root = await savePage(newPage({ title: 'Dự án: A/B', content: 'gốc #tag' }));
    const kid = await savePage(newPage({ title: 'Con 1', parentId: root.id, content: 'xem [[Dự án: A/B]] và [[Dự án: A/B#Mục|bí danh]]\n![hình|300](/api/image/0123456789abcdef.png)\n```\n[[Dự án: A/B]] trong code\n```' }));
    const gk = await savePage(newPage({ title: 'Cháu', parentId: kid.id, content: '[[Con 1]] ![[Con 1]]' }));
    await loadPages(true);
    const list = subtreeList(pageById(root.id));
    eq(list.map((x) => [x.p.title, x.depth, x.num]), [['Dự án: A/B', 0, ''], ['Con 1', 1, '1'], ['Cháu', 2, '1.1']]);
    const { files, images } = treeMarkdownFiles(list, 'Out');
    eq(files.map((f) => f.name), ['Out/Dự án A B.md', 'Out/Con 1/Con 1.md', 'Out/Con 1/Cháu.md']);
    const k = files[1].data;
    ok(k.includes('[[Dự án A B|Dự án: A/B]]'), 'liên kết tới trang có ký tự cấm phải đổi sang tên file + bí danh');
    ok(k.includes('[[Dự án A B#Mục|bí danh]]'), 'giữ #mục và bí danh');
    ok(k.includes('![hình|300](../attachments/0123456789abcdef.png)'), 'ảnh trỏ tới attachments/ theo đường dẫn tương đối');
    ok(k.includes('[[Dự án: A/B]] trong code'), 'không sửa trong khối code');
    ok(files[2].data.includes('[[Con 1]] ![[Con 1]]'), 'tên file trùng tiêu đề thì giữ nguyên liên kết');
    ok(files[0].data.startsWith('---\ntitle: "Dự án: A/B"\naliases: ["Dự án: A/B"]'), 'front matter có title và aliases');
    eq(images, ['0123456789abcdef.png']);
    void gk;
  });

  await test('Ngân sách AI: chặn khi vượt, đổi model rẻ, nút Thử không bị chặn', async () => {
    invalidateCost();
    const base = { provider: 'anthropic', models: { anthropic: 'claude-sonnet-4-5' } };
    let blocked = null;
    try { await budgetGate({ ...base, aiBudget: { limit: 1, mode: 'block', warnAt: 0.8 } }, 'chat'); } catch (e) { blocked = e; }
    ok(blocked?.budget, 'phải chặn khi đã vượt (máy chủ test có sẵn $18 chi phí)');
    const cheap = await budgetGate({ ...base, aiBudget: { limit: 1, mode: 'cheap' } }, 'chat');
    eq(cheap.models.anthropic, 'claude-haiku-4-5');
    const t = await budgetGate({ ...base, aiBudget: { limit: 1, mode: 'block' } }, 'test');
    eq(t.models.anthropic, 'claude-sonnet-4-5');
    const off = await budgetGate({ ...base, aiBudget: { limit: 0, mode: 'block' } }, 'chat');
    eq(off.models.anthropic, 'claude-sonnet-4-5');
    const roomy = await budgetGate({ ...base, aiBudget: { limit: 1000, mode: 'block' } }, 'chat');
    eq(roomy.models.anthropic, 'claude-sonnet-4-5');
  });

  await test('Tìm paper: phân biệt link / arXiv / DOI với tên paper, từ khoá', async () => {
    const { isPaperIdentifier } = await import('/js/papersearch.js');
    for (const q of ['2401.12345', 'arXiv:2510.03232v2', 'https://arxiv.org/abs/2006.11239', '10.1145/3292500.3330701', 'doi:10.1109/CVPR.2016.90',
      'cs/0601001', 'openreview.net/forum?id=abc', 'www.aclweb.org/anthology/P19-1001']) ok(isPaperIdentifier(q), `phải là định danh: ${q}`);
    for (const q of ['LEAML', 'visual question answering hallucination', 'Attention is all you need', 'CLIP: learning transferable', '', '  ']) ok(!isPaperIdentifier(q), `phải là từ khoá: ${q}`);
  });

  await test('Tìm paper: chuẩn hoá kết quả, sắp xếp, khớp thư viện, mục hàng loạt', async () => {
    const { searchItem, sortItems, matchLibrary, toBatchEntry } = await import('/js/papersearch.js');
    const a = searchItem({ paperId: 's1', title: ' LEAML:  Label-Efficient ', authors: [{ name: 'Ci-Siang Lin' }, { name: 'Y.-C. F. Wang' }], year: 2025,
      citationCount: 3, externalIds: { ArXiv: '2510.03232', DOI: '10.48550/arXiv.2510.03232' }, url: 'https://www.semanticscholar.org/paper/s1', publicationDate: '2025-10-03' });
    eq([a.title, a.authors.length, a.year, a.cites, a.query, a.pdfUrl], ['LEAML: Label-Efficient', 2, '2025', 3, '2510.03232', 'https://arxiv.org/pdf/2510.03232']);
    const b = searchItem({ paperId: 's2', title: 'Old', year: 2019, citationCount: 900, externalIds: { DOI: '10.1/x' }, openAccessPdf: { url: 'https://x/y.pdf' } });
    eq([b.query, b.pdfUrl, b.arxivId], ['10.1/x', 'https://x/y.pdf', '']);
    const c = searchItem({ paperId: 's3', title: 'No cites', year: 2024, externalIds: {} , url: 'https://site/p' });
    eq([c.cites, c.query], [null, 'https://site/p']);
    eq(sortItems([a, b, c], 'cites').map((x) => x.id), ['s2', 's1', 's3']);
    eq(sortItems([b, c, a], 'newest').map((x) => x.id), ['s1', 's3', 's2']);
    eq(sortItems([b, c, a]).map((x) => x.id), ['s2', 's3', 's1']);
    const lib = [
      { id: 'p1', title: 'Visual Question Answering with Large Models', authors: ['Nguyễn Văn A'], tags: ['vqa'] },
      { id: 'p2', title: 'Detection transformers', authors: ['B'], tags: ['visual'] },
      { id: 'p3', title: 'Question answering survey', deletedAt: '2026-01-01' },
    ];
    eq(matchLibrary(lib, 'question answering').map((p) => p.id), ['p1']);
    eq(matchLibrary(lib, 'visual').map((p) => p.id), ['p1', 'p2']);
    eq(matchLibrary(lib, 'nguyen').map((p) => p.id), ['p1']);
    eq(matchLibrary(lib, 'a').length, 0);
    const e = toBatchEntry(a);
    eq([e.title, e.authors, e.arxivId, e.year], ['LEAML: Label-Efficient', ['Ci-Siang Lin', 'Y.-C. F. Wang'], '2510.03232', '2025']);
  });

  await test('Thay PDF: xoá hoặc giữ bản cũ, nét tô, chuyển lại, giới hạn số bản', async () => {
    const { replacePdfPatch, restorePdfPatch, dropPdfVersions, MAX_PDF_VERSIONS } = await import('/js/pdfversions.js');
    const at = '2026-11-02T00:00:00Z';
    const marks = [{ id: 'm1', page: 1 }];
    const p = { pdfId: 'f_old', pdfName: 'old.pdf', pdfMarks: marks };
    const del = replacePdfPatch(p, { id: 'f_new', name: 'new.pdf' }, { deleteOld: true, at });
    eq(del.drop, ['f_old']);
    eq([del.patch.pdfId, del.patch.pdfName, del.patch.pdfMarks, del.patch.pdfVersions], ['f_new', 'new.pdf', [], []]);
    const keep = replacePdfPatch(p, { id: 'f_new', name: 'new.pdf' }, { deleteOld: false, keepMarks: true, at });
    eq(keep.drop, []);
    eq(keep.patch.pdfMarks, marks);
    eq(keep.patch.pdfVersions, [{ pdfId: 'f_old', pdfName: 'old.pdf', at, pdfMarks: marks }]);
    eq(replacePdfPatch({}, { id: 'f_a', name: 'a.pdf' }).drop, []);
    // chuyển lại bản cũ: bản đang dùng được cất vào đầu danh sách, nét tô đi theo từng bản
    const cur = { ...p, ...keep.patch, pdfMarks: [{ id: 'm2' }] };
    const back = restorePdfPatch(cur, 0, { at });
    eq([back.pdfId, back.pdfMarks, back.pdfVersions.map((v) => v.pdfId), back.pdfVersions[0].pdfMarks], ['f_old', marks, ['f_new'], [{ id: 'm2' }]]);
    eq(restorePdfPatch(cur, 5), null);
    eq(restorePdfPatch({ pdfVersions: [{ pdfId: 'f_x', pdfName: 'x.pdf' }] }, 0).pdfVersions, []);
    // giới hạn số bản cũ: bản cũ nhất bị xoá
    let q = { pdfId: 'f_0', pdfName: '0.pdf' };
    const dropped = [];
    for (let i = 1; i <= MAX_PDF_VERSIONS + 2; i++) {
      const r = replacePdfPatch(q, { id: `f_${i}`, name: `${i}.pdf` }, { deleteOld: false, at });
      dropped.push(...r.drop);
      q = { ...q, ...r.patch };
    }
    eq(q.pdfVersions.length, MAX_PDF_VERSIONS);
    eq(dropped, ['f_0', 'f_1']);
    eq(dropPdfVersions(q, 0).drop, [q.pdfVersions[0].pdfId]);
    eq(dropPdfVersions(q, 0).patch.pdfVersions.length, MAX_PDF_VERSIONS - 1);
    eq(dropPdfVersions(q).patch.pdfVersions, []);
    eq(dropPdfVersions(q).drop.length, MAX_PDF_VERSIONS);
  });

  await test('OpenAI 400: tự sửa tham số theo lời báo lỗi rồi gửi lại', async () => {
    const { adjustOpenAIBody } = await import('/js/llm.js');
    const base = { model: 'm', messages: [{ role: 'system', content: 'Trả về JSON.' }, { role: 'user', content: 'x'.repeat(10000) }], max_tokens: 32000,
      response_format: { type: 'json_schema', json_schema: { name: 'o', strict: true, schema: {} } } };
    let b = adjustOpenAIBody(base, 'max_tokens is too large: 32000. This model supports at most 16384 completion tokens, whereas you provided 32000.');
    eq(b.max_tokens, 16384);
    b = adjustOpenAIBody(base, "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.");
    eq([b.max_tokens, b.max_completion_tokens], [undefined, 32000]);
    b = adjustOpenAIBody({ ...base, max_tokens: 16000 }, "This model's maximum context length is 128000 tokens. However, you requested 166000 tokens (150000 in the messages, 16000 in the completion).");
    ok(b.messages[1].content.length < 10000 && b.messages[1].content.length > 6000 && /cắt bớt/.test(b.messages[1].content), 'cắt tin nhắn dài nhất theo tỉ lệ');
    eq(b.messages[0].content, 'Trả về JSON.');
    b = adjustOpenAIBody(base, "Invalid parameter: 'response_format' of type 'json_schema' is not supported with this model.");
    eq(b.response_format, { type: 'json_object' });
    b = adjustOpenAIBody(base, "Unsupported value: 'messages[0].role' does not support 'system' with this model.");
    eq([b.messages.length, b.messages[0].role, b.messages[0].content.startsWith('Trả về JSON.')], [1, 'user', true]);
    b = adjustOpenAIBody({ ...base, stream_options: { include_usage: true } }, "Unrecognized request argument supplied: 'stream_options'");
    ok(!('stream_options' in b), 'bỏ tham số lạ');
    eq(adjustOpenAIBody(base, 'Incorrect API key provided'), null);
    ok(base.max_tokens === 32000 && base.messages.length === 2, 'không sửa body gốc');
  });

  await test('Giao diện: chuẩn hoá lựa chọn, bảng màu, trộn màu, hình nền', async () => {
    const { normalizeAppearance, DEFAULT_APPEARANCE, PALETTES, mixHex, rotateHue, wallpapers } = await import('/js/appearance.js');
    const d = normalizeAppearance(null);
    eq([d.look, d.palette, d.glass, d.density, d.radius], ['glass', 'glass', 55, 'cozy', 'md']);
    eq(DEFAULT_APPEARANCE.palette, 'glass');
    const x = normalizeAppearance({ look: 'xyz', palette: 'không có', glass: 300, density: 'tiny', radius: 'lg', custom: 'red', uiScale: 999 });
    eq([x.look, x.palette, x.glass, x.density, x.radius, x.custom, x.uiScale], ['glass', 'glass', 100, 'cozy', 'lg', '#2f7cf6', 150]);
    eq(normalizeAppearance({ palette: 'custom', custom: '#ABCDEF', look: 'solid', glass: -5 }).custom, '#abcdef');
    eq(normalizeAppearance({ glass: -5 }).glass, 0);
    for (const id of ['glass', 'orange', 'purple', 'green', 'pink', 'rainbow', 'sunset', 'aurora', 'custom']) ok(PALETTES.some((p) => p.id === id), `thiếu bảng màu ${id}`);
    ok(PALETTES.filter((p) => p.grad).every((p) => /gradient/.test(p.grad)), 'dải màu phải là gradient');
    eq(mixHex('#000000', '#ffffff', 0.5), '#808080');
    eq(mixHex('#ff0000', '#0000ff', 1), '#ff0000');
    eq(rotateHue('#ff0000', 120), '#00ff00');
    eq(rotateHue('#808080', 90), '#808080');
    const w = wallpapers(PALETTES.find((p) => p.id === 'orange'), '#ea580c');
    ok(/radial-gradient/.test(w.light) && /radial-gradient/.test(w.dark) && !/NaN|undefined/.test(w.light + w.dark), 'hình nền hỏng');
  });

  await test('Thêm paper: gợi ý từ khoá theo đề tài', async () => {
    const { researchQueries } = await import('/js/papersearch.js');
    const q = researchQueries('Tôi đang làm VQA tiếng Việt cho ảnh y tế, dùng backbone BLIP-2, vấn đề chính là thiếu dữ liệu và tốc độ inference trên GPU 8GB.');
    ok(q.length >= 3 && q.length <= 5, `số gợi ý: ${q.length}`);
    ok(q.some((s) => /VQA/.test(s)) && q.some((s) => /BLIP-2/.test(s)), `thiếu thuật ngữ: ${q.join(' | ')}`);
    ok(q.every((s) => s.split(/\s+/).length <= 6), 'cụm quá dài');
    eq(researchQueries(''), []);
    eq(researchQueries('a, a, A'), []);
  });

  await test('Menu chuột phải: mục theo ngữ cảnh, nhận diện ô nhập', async () => {
    const { menuItems, editableOf } = await import('/js/contextmenu.js');
    const ids = (o) => menuItems(o).map((x) => (x.sep ? '|' : `${x.id}${x.disabled ? '-' : ''}`)).join(' ');
    eq(ids({ editable: true, selected: true }), 'cut copy paste | selectAll');
    eq(ids({ editable: true }), 'cut- copy- paste | selectAll');
    eq(ids({ editable: true, readOnly: true, selected: true }), 'copy selectAll');
    eq(ids({ selected: true, link: 'https://x' }), 'copy | copyLink');
    eq(ids({ link: 'https://x' }), 'copyLink');
    eq(menuItems({}), []);
    const box = document.createElement('div');
    box.innerHTML = '<input id="a" type="text"><input id="b" type="checkbox"><textarea id="c" readonly></textarea><div id="d" contenteditable="true"><p><b id="e">x</b></p></div><span id="f">y</span>';
    document.body.appendChild(box);
    try {
      eq(editableOf(box.querySelector('#a'))?.el.id, 'a');
      eq(editableOf(box.querySelector('#b')), null);
      eq(editableOf(box.querySelector('#c'))?.readOnly, true);
      eq(editableOf(box.querySelector('#e'))?.el.id, 'd');
      eq(editableOf(box.querySelector('#f')), null);
    } finally { box.remove(); }
  });

  await test('Tra arXiv dự phòng qua OpenAlex khi máy chủ không ra mạng', async () => {
    const { openAlexArxivSource, openAlexAbstract } = await import('/js/papersearch.js');
    eq(openAlexAbstract({ world: [1], Hello: [0], again: [2] }), 'Hello world again');
    eq(openAlexAbstract(null), '');
    const s = openAlexArxivSource({ title: ' Consistency  and Uncertainty ', publication_year: 2024,
      authorships: [{ author: { display_name: 'Zaid Khan' } }, { author: { display_name: 'Yun Fu' } }], abstract_inverted_index: { We: [0], study: [1] } }, '2404.10193v2');
    eq([s.title, s.authors, s.year, s.arxivId, s.pdfUrl, s.kind], ['Consistency and Uncertainty', 'Zaid Khan, Yun Fu', '2024', '2404.10193v2', 'https://arxiv.org/pdf/2404.10193', 'abstract (OpenAlex)']);
    ok(s.text.includes('Abstract:\nWe study'), 'có abstract trong text');
    eq(openAlexArxivSource({ title: '' }, '1'), null);
  });
} catch (e) {
  results.push({ name: 'nạp module', ok: false, error: String(e?.stack || e) });
}
out.textContent = `RESULT:${JSON.stringify(results)}`;
