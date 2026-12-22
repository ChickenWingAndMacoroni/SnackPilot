function makeSeed(state) {
  const prods = state.products.filter((p) => p.active);
  prods.forEach((p, i) => { p.stock = 25; if (i % 3 !== 2) p.cost = Math.round(p.price * 0.55); if (i === 0) p.pack = 10; });
  prods[0].stock = 3; prods[1].stock = 0; prods[5].stock = 30;
  const sales = [], shifts = [];
  let seq = 0, r = 7;
  const rnd = () => (r = (r * 1103515245 + 12345) % 2147483648) / 2147483648;
  const sellers = prods.filter((p, i) => i !== 5); // Nr. 5 = Ladenhüter
  const days = [];
  for (let d = new Date(2026, 10, 16); d <= new Date(2026, 11, 11); d.setDate(d.getDate() + 1)) if (d.getDay() % 6) days.push(new Date(d));
  days.forEach((d, di) => {
    [[9, 30], [11, 20]].forEach(([h, m], bi) => {
      const id = 'sh' + di + '_' + bi;
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m - 5).getTime();
      const n = 8 + Math.floor(rnd() * 10) + (d.getDay() === 1 ? 6 : 0);
      let revenue = 0; const items = {};
      for (let k = 0; k < n; k++) {
        const p = sellers[Math.floor(rnd() * sellers.length)], q = 1 + Math.floor(rnd() * 2);
        const it = [p.id, q, p.price]; if (p.cost != null) it.push(p.cost);
        sales.push({ id: 'x' + seq++, t: start + 5 * 60000 + Math.floor(rnd() * 18 * 60000), s: id, i: [it], tot: q * p.price, giv: q * p.price });
        revenue += q * p.price; items[p.id] = (items[p.id] || 0) + q;
      }
      const loss = di < 8 ? [150, 0, 80, 0, 200][di % 5] : 0;
      shifts.push({ id, start, end: start + 25 * 60000, sellers: 'Team ' + (bi + 1), startCash: 1000, startExpected: 1000, cash: [],
        revenue, count: n, voids: 0, voidSum: 0, expected: 1000 + revenue, counted: 1000 + revenue - loss, diff: -loss, counts: {},
        stock: di < 8 && bi === 0 ? [[prods[0].id, 10, 9]] : [], items });
    });
  });
  state.sales = sales; state.shifts = shifts; state.cashExpected = 1000; state.shift = null;
  return state;
}


module.exports = { makeSeed };
