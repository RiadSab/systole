// The donation receipt a blood centre prints for the donor. Its QR code opens the unit in the citizen portal.

import QRCode from "qrcode";

const componentNames: Record<string, [fr: string, ar: string]> = {
  RedCells: ["Globules rouges", "كريات حمراء"],
  Platelets: ["Plaquettes", "صفائح دموية"],
  Plasma: ["Plasma", "بلازما"],
};

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const date = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString("fr-MA", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Casablanca",
  });

export async function receiptHtml(receipt: {
  institution: string;
  unitId: string;
  component: string;
  bloodGroup: string;
  collectedAt: number;
  link: string;
}) {
  const qr = await QRCode.toString(receipt.link, { type: "svg", margin: 1, width: 200 });
  const [componentFr, componentAr] = componentNames[receipt.component];
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Reçu de don ${escape(receipt.unitId.slice(0, 10))}</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; max-width: 420px; margin: 24px auto; padding: 0 16px; color: #1d1d1b; }
  h1 { font-size: 20px; margin: 0; color: #a3122a; }
  .ar { direction: rtl; text-align: right; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 12px; }
  dt { color: #6b6b66; }
  dd { margin: 0; }
  .id { font: 12px ui-monospace, monospace; overflow-wrap: anywhere; }
  .qr { text-align: center; margin: 16px 0 8px; }
  .qr svg { width: 200px; height: 200px; }
  @media print { button { display: none; } }
</style>
</head>
<body>
<h1>Reçu de don de sang</h1>
<p class="ar"><strong>إيصال التبرع بالدم</strong></p>
<p>${escape(receipt.institution)}</p>
<p>Merci pour votre don.<br><span class="ar">شكرا على تبرعكم.</span></p>
<dl>
  <dt>Groupe sanguin · الفصيلة</dt><dd>${escape(receipt.bloodGroup)}</dd>
  <dt>Composant · المكوّن</dt><dd>${componentFr} · ${componentAr}</dd>
  <dt>Date du don · تاريخ التبرع</dt><dd>${date(receipt.collectedAt)}</dd>
</dl>
<div class="qr">${qr}</div>
<p>Scannez ce code pour suivre votre don sur le registre public.</p>
<p class="ar">امسحوا هذا الرمز لتتبع تبرعكم في السجل العمومي.</p>
<p class="id">${escape(receipt.unitId)}</p>
<p class="id">${escape(receipt.link)}</p>
<button onclick="print()">Imprimer · طباعة</button>
</body>
</html>`;
}
