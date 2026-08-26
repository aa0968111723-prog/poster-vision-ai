import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import initSqlJs, { type Database } from "sql.js";
import type { AnalysisResult, FeedbackRecord } from "./types.ts";

const DATA_DIR = join(process.cwd(), "data");
const DB_PATH = join(DATA_DIR, "poster-vision.sqlite");

let dbPromise: Promise<Database | null> | null = null;
const memory = new Map<string, AnalysisResult>();

async function getDb(): Promise<Database | null> {
  if (!dbPromise) {
    dbPromise = (async () => {
      try {
        const SQL = await initSqlJs({
          locateFile: (file: string) => join(process.cwd(), "node_modules/sql.js/dist", file),
        });
        mkdirSync(DATA_DIR, { recursive: true });
        const db = existsSync(DB_PATH) ? new SQL.Database(readFileSync(DB_PATH)) : new SQL.Database();
        db.run(`
          CREATE TABLE IF NOT EXISTS analyses (
            id TEXT PRIMARY KEY,
            created_at TEXT NOT NULL,
            purpose TEXT,
            result_json TEXT NOT NULL,
            save_image INTEGER DEFAULT 0
          );
          CREATE TABLE IF NOT EXISTS feedback (
            id TEXT PRIMARY KEY,
            analysis_id TEXT,
            recommendation_id TEXT,
            action TEXT,
            note TEXT,
            created_at TEXT
          );
          CREATE TABLE IF NOT EXISTS preferences (
            key TEXT PRIMARY KEY,
            value TEXT,
            updated_at TEXT
          );
        `);
        persist(db);
        return db;
      } catch {
        return null;
      }
    })();
  }
  return dbPromise;
}

function persist(db: Database) {
  try {
    mkdirSync(dirname(DB_PATH), { recursive: true });
    writeFileSync(DB_PATH, Buffer.from(db.export()));
  } catch {
    // Vercel / read-only: keep in-memory only
  }
}

export async function putAnalysis(result: AnalysisResult) {
  memory.set(result.id, result);
  const db = await getDb();
  if (!db) return;
  db.run("INSERT OR REPLACE INTO analyses (id, created_at, purpose, result_json, save_image) VALUES (?, ?, ?, ?, ?)", [
    result.id,
    result.createdAt,
    result.purpose,
    JSON.stringify(result),
    result.saveImage ? 1 : 0,
  ]);
  persist(db);
}

export async function getAnalysis(id: string): Promise<AnalysisResult | null> {
  const hit = memory.get(id);
  if (hit) return hit;
  const db = await getDb();
  if (!db) return null;
  const stmt = db.prepare("SELECT result_json FROM analyses WHERE id = ?");
  stmt.bind([id]);
  if (!stmt.step()) {
    stmt.free();
    return null;
  }
  const row = stmt.getAsObject() as { result_json: string };
  stmt.free();
  const parsed = JSON.parse(row.result_json) as AnalysisResult;
  memory.set(id, parsed);
  return parsed;
}

export async function deleteAnalysis(id: string): Promise<boolean> {
  memory.delete(id);
  const db = await getDb();
  if (db) {
    db.run("DELETE FROM analyses WHERE id = ?", [id]);
    db.run("DELETE FROM feedback WHERE analysis_id = ?", [id]);
    persist(db);
  }
  return true;
}

export async function listAnalyses(limit = 30): Promise<AnalysisResult[]> {
  const db = await getDb();
  if (!db) return [...memory.values()].slice(0, limit);
  const stmt = db.prepare("SELECT result_json FROM analyses ORDER BY created_at DESC LIMIT ?");
  stmt.bind([limit]);
  const out: AnalysisResult[] = [];
  while (stmt.step()) {
    const row = stmt.getAsObject() as { result_json: string };
    out.push(JSON.parse(row.result_json) as AnalysisResult);
  }
  stmt.free();
  return out;
}

export async function addFeedback(record: FeedbackRecord) {
  const db = await getDb();
  if (!db) return;
  db.run(
    "INSERT INTO feedback (id, analysis_id, recommendation_id, action, note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [record.id, record.analysisId, record.recommendationId, record.action, record.note ?? "", record.createdAt],
  );
  persist(db);
}

export async function listFeedback(analysisId?: string): Promise<FeedbackRecord[]> {
  const db = await getDb();
  if (!db) return [];
  const stmt = analysisId
    ? db.prepare("SELECT * FROM feedback WHERE analysis_id = ? ORDER BY created_at DESC")
    : db.prepare("SELECT * FROM feedback ORDER BY created_at DESC LIMIT 200");
  if (analysisId) stmt.bind([analysisId]);
  const out: FeedbackRecord[] = [];
  while (stmt.step()) {
    const row = stmt.getAsObject() as Record<string, string>;
    out.push({
      id: row.id,
      analysisId: row.analysis_id,
      recommendationId: row.recommendation_id,
      action: row.action as FeedbackRecord["action"],
      note: row.note,
      createdAt: row.created_at,
    });
  }
  stmt.free();
  return out;
}

export async function feedbackCounts(): Promise<Record<string, number>> {
  const db = await getDb();
  if (!db) return {};
  const stmt = db.prepare("SELECT action, COUNT(*) as n FROM feedback GROUP BY action");
  const counts: Record<string, number> = {};
  while (stmt.step()) {
    const row = stmt.getAsObject() as { action: string; n: number };
    counts[row.action] = Number(row.n);
  }
  stmt.free();
  return counts;
}

export async function sqliteAvailable(): Promise<boolean> {
  const db = await getDb();
  return Boolean(db);
}
