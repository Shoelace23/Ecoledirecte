/**
 * EcoleDirecte Extractor v2.1 — compte famille
 * URLs : /familles/{familleId}/eleves/{eleveId}/...
 */

import axios, { AxiosInstance } from "axios";
import * as fs from "fs";
import * as path from "path";
import { Parser as Json2CsvParser } from "json2csv";
import * as dotenv from "dotenv";

dotenv.config();

const BASE_URL      = "https://api.ecoledirecte.com/v3";
const OUTPUT_DIR    = "./output";
const ED_TOKEN      = process.env.ED_TOKEN ?? "";
const ED_2FA        = process.env.ED_2FA_TOKEN ?? "";
const ED_FAMILLE_ID = parseInt(process.env.ED_FAMILLE_ID ?? "0", 10);
const ED_ELEVE_ID   = parseInt(process.env.ED_ELEVE_ID ?? "0", 10);

if (!ED_TOKEN || !ED_FAMILLE_ID || !ED_ELEVE_ID) {
  console.error("❌  Manque ED_TOKEN, ED_FAMILLE_ID ou ED_ELEVE_ID dans le .env");
  process.exit(1);
}

// URL de base pour toutes les requêtes élève
const ELEVE_BASE = `/familles/${ED_FAMILLE_ID}/eleves/${ED_ELEVE_ID}`;

interface Note {
  id: number; devoir: string; matiere: string; codeMatiere: string;
  noteSur: number; note: string; coef: string;
  moyenneClasse: string; minClasse: string; maxClasse: string;
  date: string; periode: string; appreciations: string;
}

interface Cours {
  id: number; matiere: string; professeurs: string;
  salle: string; heureDebut: string; heureFin: string; jour: string;
}

interface Devoir {
  id: number; matiere: string; date: string;
  dateEcheance: string; aFaire: string; contenu: string;
}

interface Message {
  id: number; objet: string; from: string;
  date: string; read: boolean; content: string;
}

function buildClient(): AxiosInstance {
  return axios.create({
    baseURL: BASE_URL,
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Token": ED_TOKEN,
      "2fa-Token": ED_2FA,
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36",
      "Origin": "https://www.ecoledirecte.com",
      "Referer": "https://www.ecoledirecte.com/",
    },
  });
}

function encodePayload(obj: Record<string, unknown>): string {
  return `data=${encodeURIComponent(JSON.stringify(obj))}`;
}

function decodeBase64Html(s: string): string {
  if (!s) return "";
  try { return Buffer.from(s, "base64").toString("utf-8").replace(/<[^>]*>/g, "").trim(); }
  catch { return s; }
}

function isoWeekBounds(offsetWeeks = 0): [string, string] {
  const now = new Date();
  const day = now.getDay() === 0 ? 7 : now.getDay();
  const monday = new Date(now);
  monday.setDate(now.getDate() - day + 1 + offsetWeeks * 7);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const fmt = (d: Date) => d.toISOString().split("T")[0];
  return [fmt(monday), fmt(sunday)];
}

async function fetchNotes(client: AxiosInstance): Promise<Note[]> {
  console.log("📑  Récupération des notes...");
  const res = await client.post(`${ELEVE_BASE}/notes.awp?verbe=get&v=4`, encodePayload({}));
  const periodes: any[] = res.data?.data?.periodes ?? [];
  const notes: Note[] = [];
  for (const periode of periodes) {
    for (const matiere of periode.enseignements ?? []) {
      for (const n of matiere.notes ?? []) {
        notes.push({
          id: n.id, devoir: n.devoir ?? "",
          matiere: matiere.libelle ?? "", codeMatiere: matiere.codeMatiere ?? "",
          noteSur: n.noteSur ?? 20, note: n.valeur ?? "", coef: n.coef ?? "1",
          moyenneClasse: n.moyenneClasse ?? "", minClasse: n.minClasse ?? "", maxClasse: n.maxClasse ?? "",
          date: n.date ?? "", periode: periode.periode ?? "", appreciations: n.appreciations ?? "",
        });
      }
    }
  }
  console.log(`   → ${notes.length} note(s)`);
  return notes;
}

async function fetchEmploiDuTemps(client: AxiosInstance): Promise<Cours[]> {
  console.log("📅  Récupération de l'emploi du temps (2 semaines)...");
  const allCours: Cours[] = [];
  for (const offset of [0, 1]) {
    const [debut, fin] = isoWeekBounds(offset);
    const res = await client.post(
      `${ELEVE_BASE}/emploidutemps.awp?verbe=get&v=4`,
      encodePayload({ dateDebut: debut, dateFin: fin })
    );
    const jours: any[] = res.data?.data ?? [];
    for (const jour of jours) {
      for (const cours of jour.cours ?? []) {
        allCours.push({
          id: cours.id ?? 0, matiere: cours.matiere ?? "",
          professeurs: (cours.professeurs ?? []).map((p: any) => p.nom).join(", "),
          salle: (cours.salles ?? []).join(", "),
          heureDebut: cours.heureDebut ?? "", heureFin: cours.heureFin ?? "",
          jour: jour.date ?? "",
        });
      }
    }
  }
  console.log(`   → ${allCours.length} créneau(x)`);
  return allCours;
}

async function fetchCahierDeTexte(client: AxiosInstance): Promise<Devoir[]> {
  console.log("📚  Récupération du cahier de texte...");
  const [debut] = isoWeekBounds(0);
  const [, fin] = isoWeekBounds(3);
  const res = await client.post(
    `${ELEVE_BASE}/cahierdetexte.awp?verbe=get&v=4`,
    encodePayload({ dateDebut: debut, dateFin: fin })
  );
  const devoirs: Devoir[] = [];
  const raw: Record<string, any> = res.data?.data ?? {};
  for (const [date, matieresParJour] of Object.entries(raw)) {
    for (const [, cours] of Object.entries(matieresParJour as any)) {
      const c = cours as any;
      devoirs.push({
        id: c.id ?? 0, matiere: c.matiere?.libelle ?? "", date,
        dateEcheance: c.aFaire?.date ?? "",
        aFaire: decodeBase64Html(c.aFaire?.contenu ?? ""),
        contenu: decodeBase64Html(c.contenu ?? ""),
      });
    }
  }
  console.log(`   → ${devoirs.length} devoir(s)`);
  return devoirs;
}

async function fetchMessages(client: AxiosInstance): Promise<Message[]> {
  console.log("✉️   Récupération des messages...");
  // Les messages sont sur le compte famille, pas élève
  const listRes = await client.post(
    `/familles/${ED_FAMILLE_ID}/messages.awp?verbe=get&v=4`,
    encodePayload({ typeRecuperation: "received", idDossier: 0, orderBy: "date", order: "desc", query: "", onlyRead: null, page: 0, itemsPerPage: 50 })
  );
  const rawMessages: any[] = listRes.data?.data?.messages?.received ?? [];
  const messages: Message[] = [];
  for (const m of rawMessages.slice(0, 30)) {
    let content = "";
    try {
      const detailRes = await client.post(
        `/familles/${ED_FAMILLE_ID}/messages/${m.id}.awp?verbe=get&v=4`,
        encodePayload({ mode: "destinataire" })
      );
      content = decodeBase64Html(detailRes.data?.data?.content ?? "");
    } catch { content = "(non disponible)"; }
    messages.push({ id: m.id, objet: m.objet ?? "", from: m.from?.name ?? "", date: m.date ?? "", read: !!m.read, content });
  }
  console.log(`   → ${messages.length} message(s)`);
  return messages;
}

function saveJson(name: string, data: unknown): void {
  const p = path.join(OUTPUT_DIR, `${name}.json`);
  fs.writeFileSync(p, JSON.stringify(data, null, 2), "utf-8");
  console.log(`   💾  ${p}`);
}

function saveCsv<T extends object>(name: string, data: T[]): void {
  if (!data.length) { console.log(`   ⚠️  Vide : ${name}.csv`); return; }
  const parser = new Json2CsvParser({ fields: Object.keys(data[0]) as any });
  const p = path.join(OUTPUT_DIR, `${name}.csv`);
  fs.writeFileSync(p, parser.parse(data), "utf-8");
  console.log(`   💾  ${p}`);
}

function save<T extends object>(name: string, data: T[]): void {
  saveJson(name, data); saveCsv(name, data);
}

async function main() {
  console.log("\n═══════════════════════════════════════");
  console.log("    EcoleDirecte Extractor v2.1        ");
  console.log("═══════════════════════════════════════\n");

  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const client = buildClient();
  console.log(`🔑  Famille ${ED_FAMILLE_ID} — Élève ${ED_ELEVE_ID}\n`);

  try {
    const [notes, emploiDuTemps, devoirs, messages] = await Promise.all([
      fetchNotes(client),
      fetchEmploiDuTemps(client),
      fetchCahierDeTexte(client),
      fetchMessages(client),
    ]);

    console.log("\n💾  Sauvegarde...");
    save("notes", notes);
    save("emploi_du_temps", emploiDuTemps);
    save("cahier_de_texte", devoirs);
    save("messages", messages);

    console.log(`
╔═══════════════════════════════════════╗
║        Extraction terminée ✅         ║
╠═══════════════════════════════════════╣
║  Notes             : ${String(notes.length).padEnd(16)} ║
║  Cours (2 sem.)    : ${String(emploiDuTemps.length).padEnd(16)} ║
║  Devoirs           : ${String(devoirs.length).padEnd(16)} ║
║  Messages          : ${String(messages.length).padEnd(16)} ║
╠═══════════════════════════════════════╣
║  Fichiers dans ./output/              ║
╚═══════════════════════════════════════╝
    `);
  } catch (err: any) {
    console.error("\n❌  Erreur :", err.response?.data ?? err.message);
    if (err.response?.data?.code === 520 || err.response?.status === 401) {
      console.error("⚠️   Token expiré — récupère un nouveau X-Token depuis Chrome DevTools.");
    }
    process.exit(1);
  }
}

main();
