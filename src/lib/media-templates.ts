export type BlueprintKind = "chair" | "table" | "lamp" | "sofa" | "cabinet";

function escXml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function inferBlueprintKind(category: string, title: string): BlueprintKind {
  const hay = `${category} ${title}`.toLowerCase();
  if (hay.includes("lampu") || hay.includes("lamp") || hay.includes("pendant")) {
    return "lamp";
  }
  if (hay.includes("sofa") || hay.includes("lounge")) {
    return "sofa";
  }
  if (hay.includes("kursi") || hay.includes("bangku") || hay.includes("chair")) {
    return "chair";
  }
  if (hay.includes("lemari") || hay.includes("bufet") || hay.includes("kabinet") || hay.includes("nakas")) {
    return "cabinet";
  }
  return "table";
}

export function generateBlueprintSvg(params: {
  kind: BlueprintKind;
  code: string;
  title: string;
  dimensions: string;
  wood: string;
  moistureLimitPct: number;
  specVersion: number;
}): string {
  const code = escXml(params.code);
  const gridId = params.code.replace(/[^A-Za-z0-9_-]/g, "_");
  const title = escXml(params.title);
  const dims = escXml(params.dimensions);
  const wood = escXml(params.wood);
  const moisture = escXml(`MC <= ${params.moistureLimitPct}%`);

  let drawing = "";
  switch (params.kind) {
    case "chair":
      drawing = `
        <!-- Front elevation: dining chair -->
        <g stroke="#0F766E" stroke-width="2" fill="none">
          <rect x="74" y="46" width="92" height="58" rx="6" fill="#0F766E" fill-opacity="0.06"/>
          <line x1="94" y1="54" x2="94" y2="96" stroke-width="1.5"/>
          <line x1="120" y1="54" x2="120" y2="96" stroke-width="1.5"/>
          <line x1="146" y1="54" x2="146" y2="96" stroke-width="1.5"/>
          <rect x="66" y="106" width="108" height="14" rx="4" fill="#0F766E" fill-opacity="0.14"/>
          <line x1="76" y1="120" x2="72" y2="176" stroke-width="3"/>
          <line x1="164" y1="120" x2="168" y2="176" stroke-width="3"/>
          <line x1="75" y1="150" x2="165" y2="150" stroke-width="1.5" stroke-dasharray="4 3"/>
        </g>
        <!-- Side profile -->
        <g stroke="#334155" stroke-width="2" fill="none">
          <path d="M 248 46 L 258 108 L 328 108" stroke-width="3"/>
          <rect x="256" y="106" width="76" height="12" rx="3" fill="#334155" fill-opacity="0.1"/>
          <line x1="258" y1="118" x2="250" y2="176" stroke-width="3"/>
          <line x1="324" y1="118" x2="328" y2="176" stroke-width="3"/>
          <line x1="254" y1="150" x2="326" y2="150" stroke-width="1.5"/>
        </g>
        <text x="120" y="194" text-anchor="middle" fill="#64748B" font-size="9">TAMPAK DEPAN</text>
        <text x="290" y="194" text-anchor="middle" fill="#64748B" font-size="9">TAMPAK SAMPING</text>
      `;
      break;
    case "lamp":
      drawing = `
        <!-- Pendant bamboo woven lamp -->
        <g stroke="#0F766E" stroke-width="2" fill="none">
          <line x1="130" y1="36" x2="130" y2="66" stroke="#334155" stroke-width="2"/>
          <rect x="116" y="34" width="28" height="6" rx="2" fill="#334155"/>
          <ellipse cx="130" cy="70" rx="24" ry="8" fill="#0F766E" fill-opacity="0.1"/>
          <path d="M 106 70 C 74 96, 70 132, 92 162 L 168 162 C 190 132, 186 96, 154 70" fill="#0F766E" fill-opacity="0.07"/>
          <path d="M 94 98 Q 130 112 166 98" stroke-width="1.3" stroke-dasharray="3 3"/>
          <path d="M 84 126 Q 130 142 176 126" stroke-width="1.3" stroke-dasharray="3 3"/>
          <path d="M 112 76 Q 106 120 114 160" stroke-width="1.2"/>
          <path d="M 148 76 Q 154 120 146 160" stroke-width="1.2"/>
          <circle cx="130" cy="116" r="11" stroke="#B45309" stroke-width="1.6" fill="#FEF3C7" fill-opacity="0.5"/>
          <ellipse cx="130" cy="162" rx="38" ry="8" stroke-width="1.6"/>
        </g>
        <!-- Top radial weave pattern -->
        <g stroke="#334155" stroke-width="1.6" fill="none">
          <circle cx="292" cy="114" r="46" fill="#334155" fill-opacity="0.05"/>
          <circle cx="292" cy="114" r="28" stroke-dasharray="4 3"/>
          <circle cx="292" cy="114" r="11"/>
          <line x1="246" y1="114" x2="338" y2="114" stroke-width="1"/>
          <line x1="292" y1="68" x2="292" y2="160" stroke-width="1"/>
        </g>
        <text x="130" y="192" text-anchor="middle" fill="#64748B" font-size="9">POTONGAN VERTIKAL</text>
        <text x="292" y="192" text-anchor="middle" fill="#64748B" font-size="9">TAMPAK ATAS ANYAMAN</text>
      `;
      break;
    case "sofa":
      drawing = `
        <!-- Rattan & teak 2-seater lounge sofa -->
        <g stroke="#0F766E" stroke-width="2" fill="none">
          <rect x="52" y="64" width="212" height="54" rx="10" fill="#0F766E" fill-opacity="0.07"/>
          <rect x="44" y="92" width="20" height="58" rx="6" fill="#0F766E" fill-opacity="0.14"/>
          <rect x="252" y="92" width="20" height="58" rx="6" fill="#0F766E" fill-opacity="0.14"/>
          <rect x="66" y="114" width="90" height="24" rx="5" fill="#0F766E" fill-opacity="0.12"/>
          <rect x="160" y="114" width="90" height="24" rx="5" fill="#0F766E" fill-opacity="0.12"/>
          <rect x="58" y="138" width="200" height="12" rx="3" fill="#334155" fill-opacity="0.12"/>
          <line x1="68" y1="150" x2="62" y2="176" stroke="#334155" stroke-width="3"/>
          <line x1="248" y1="150" x2="254" y2="176" stroke="#334155" stroke-width="3"/>
          <line x1="158" y1="150" x2="158" y2="174" stroke="#334155" stroke-width="2.5"/>
          <path d="M 74 78 L 242 78 M 74 96 L 242 96" stroke-width="1" stroke-dasharray="5 4"/>
        </g>
        <!-- Cushion depth profile -->
        <g stroke="#334155" stroke-width="1.8" fill="none">
          <path d="M 304 68 L 314 138 L 366 138" stroke-width="2.6"/>
          <rect x="314" y="116" width="54" height="22" rx="4" fill="#0F766E" fill-opacity="0.1"/>
          <line x1="314" y1="140" x2="310" y2="176" stroke-width="2.6"/>
          <line x1="362" y1="140" x2="366" y2="176" stroke-width="2.6"/>
        </g>
        <text x="158" y="194" text-anchor="middle" fill="#64748B" font-size="9">TAMPAK DEPAN SOFA</text>
        <text x="338" y="194" text-anchor="middle" fill="#64748B" font-size="9">PROFIL SAMPING</text>
      `;
      break;
    case "cabinet":
      drawing = `
        <!-- Sideboard / buffet cabinet -->
        <g stroke="#0F766E" stroke-width="2" fill="none">
          <rect x="54" y="56" width="232" height="12" rx="3" fill="#0F766E" fill-opacity="0.15"/>
          <rect x="60" y="68" width="220" height="84" rx="4" fill="#0F766E" fill-opacity="0.06"/>
          <line x1="133" y1="68" x2="133" y2="152"/>
          <line x1="207" y1="68" x2="207" y2="152"/>
          <line x1="133" y1="110" x2="207" y2="110" stroke-width="1.5"/>
          <circle cx="122" cy="110" r="3" fill="#0F766E"/>
          <circle cx="218" cy="110" r="3" fill="#0F766E"/>
          <line x1="162" y1="89" x2="178" y2="89" stroke-width="2"/>
          <line x1="162" y1="131" x2="178" y2="131" stroke-width="2"/>
          <line x1="74" y1="152" x2="70" y2="178" stroke="#334155" stroke-width="3"/>
          <line x1="266" y1="152" x2="270" y2="178" stroke="#334155" stroke-width="3"/>
        </g>
        <g stroke="#334155" stroke-width="1.8" fill="none">
          <rect x="312" y="56" width="54" height="96" rx="4" fill="#334155" fill-opacity="0.06"/>
          <line x1="320" y1="152" x2="318" y2="178" stroke-width="2.6"/>
          <line x1="358" y1="152" x2="360" y2="178" stroke-width="2.6"/>
        </g>
        <text x="170" y="194" text-anchor="middle" fill="#64748B" font-size="9">TAMPAK DEPAN BUFET</text>
        <text x="339" y="194" text-anchor="middle" fill="#64748B" font-size="9">SAMPING</text>
      `;
      break;
    case "table":
    default:
      drawing = `
        <!-- Console / dining table with apron drawers -->
        <g stroke="#0F766E" stroke-width="2" fill="none">
          <rect x="50" y="64" width="236" height="16" rx="4" fill="#0F766E" fill-opacity="0.16"/>
          <rect x="64" y="80" width="208" height="28" rx="3" fill="#0F766E" fill-opacity="0.06"/>
          <line x1="168" y1="80" x2="168" y2="108"/>
          <line x1="108" y1="94" x2="126" y2="94" stroke-width="2"/>
          <line x1="210" y1="94" x2="228" y2="94" stroke-width="2"/>
          <rect x="64" y="108" width="12" height="68" fill="#334155" fill-opacity="0.14"/>
          <rect x="260" y="108" width="12" height="68" fill="#334155" fill-opacity="0.14"/>
          <line x1="76" y1="158" x2="260" y2="158" stroke-width="1.6" stroke-dasharray="5 3"/>
        </g>
        <!-- Top slab view -->
        <g stroke="#334155" stroke-width="1.6" fill="none">
          <rect x="308" y="66" width="60" height="106" rx="4" fill="#0F766E" fill-opacity="0.07"/>
          <line x1="308" y1="119" x2="368" y2="119" stroke-dasharray="3 3"/>
        </g>
        <text x="168" y="194" text-anchor="middle" fill="#64748B" font-size="9">TAMPAK DEPAN MEJA</text>
        <text x="338" y="194" text-anchor="middle" fill="#64748B" font-size="9">TOP VIEW</text>
      `;
      break;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 226" width="420" height="226" role="img" aria-label="Gambar kerja ${title}">
  <defs>
    <pattern id="grid-${gridId}" width="18" height="18" patternUnits="userSpaceOnUse">
      <path d="M 18 0 L 0 0 0 18" fill="none" stroke="#CBD5E1" stroke-opacity="0.45" stroke-width="0.6"/>
    </pattern>
  </defs>
  <rect width="420" height="226" fill="#F8FAFC"/>
  <rect width="420" height="226" fill="url(#grid-${gridId})"/>
  <rect x="10" y="10" width="400" height="206" rx="8" fill="none" stroke="#94A3B8" stroke-width="1"/>
  <text x="20" y="26" fill="#0F172A" font-family="sans-serif" font-size="10.5" font-weight="700">${code} · ${title}</text>
  <text x="400" y="26" text-anchor="end" fill="#0F766E" font-family="sans-serif" font-size="9.5" font-weight="600">Spec v${params.specVersion} · ${moisture}</text>
  ${drawing}
  <text x="20" y="210" fill="#475569" font-family="sans-serif" font-size="9">${wood} · Dimensi ${dims}</text>
  <text x="400" y="210" text-anchor="end" fill="#64748B" font-family="sans-serif" font-size="8.5">KriyaEkspor Indonesia · Terlindungi NDA</text>
</svg>`;
}

export function generateStepCadContent(params: {
  code: string;
  title: string;
  dimensions: string;
  wood: string;
  moistureLimitPct: number;
  workshopName: string;
  specVersion: number;
}): string {
  const now = new Date().toISOString().slice(0, 19);
  return [
    "ISO-10303-21;",
    "HEADER;",
    `FILE_DESCRIPTION(('KriyaEkspor Indonesia Technical CAD Specification - ${params.title}'),'2;1');`,
    `FILE_NAME('${params.code.toLowerCase()}-v${params.specVersion}.step','${now}',('${params.workshopName}'),('KriyaEkspor Indonesia'),'KriyaEkspor CAD Vault','AP214','Protected under NDA');`,
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));",
    "ENDSEC;",
    "DATA;",
    `#10=PRODUCT('${params.code}','${params.title}','Material: ${params.wood} | Dim: ${params.dimensions} | Max MC: ${params.moistureLimitPct}%',(#20));`,
    "#20=PRODUCT_CONTEXT('',#30,'mechanical');",
    "#30=APPLICATION_CONTEXT('configuration controlled 3d designs of mechanical parts and assemblies');",
    "#40=CARTESIAN_POINT('Origin',(0.0,0.0,0.0));",
    "#50=DIRECTION('AxisZ',(0.0,0.0,1.0));",
    "#60=DIRECTION('RefX',(1.0,0.0,0.0));",
    "#70=AXIS2_PLACEMENT_3D('Placement',#40,#50,#60);",
    "ENDSEC;",
    "END-ISO-10303-21;",
    "",
  ].join("\n");
}

export function generateSampleReceiptSvg(params: {
  title: string;
  subtitle: string;
  detail: string;
  badge: string;
}): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 220" width="360" height="220">
  <rect width="360" height="220" rx="12" fill="#F8FAFC"/>
  <rect x="14" y="14" width="332" height="192" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
  <rect x="28" y="28" width="128" height="22" rx="11" fill="#CCFBF1"/>
  <text x="92" y="43" text-anchor="middle" fill="#0F766E" font-family="sans-serif" font-size="10" font-weight="700">${escXml(params.badge)}</text>
  <text x="28" y="76" fill="#0F172A" font-family="sans-serif" font-size="14" font-weight="700">${escXml(params.title)}</text>
  <text x="28" y="98" fill="#475569" font-family="sans-serif" font-size="11">${escXml(params.subtitle)}</text>
  <line x1="28" y1="116" x2="332" y2="116" stroke="#E2E8F0" stroke-width="1"/>
  <text x="28" y="138" fill="#334155" font-family="sans-serif" font-size="10.5">${escXml(params.detail)}</text>
  <text x="28" y="184" fill="#64748B" font-family="sans-serif" font-size="9">Arsip Bukti Digital · KriyaEkspor Indonesia</text>
</svg>`;
}
