import type { Database } from "../../db/client.ts";
import { ApiError } from "../../http/errors.ts";
import { findProject } from "../projects/queries.ts";
import { readProjectId } from "../projects/validation.ts";
import {
  deleteKnowledgeBaseRow,
  insertKnowledgeBase,
  selectKnowledgeBases,
  updateKnowledgeBaseName,
} from "./queries.ts";
import { readKnowledgeBaseId, readKnowledgeBaseName } from "./validation.ts";

export async function listKnowledgeBases(db: Database, id: string) {
  const projectId = readProjectId(id);
  if (!(await findProject(db, projectId))) {
    throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
  }
  return selectKnowledgeBases(db, projectId);
}

export function createKnowledgeBase(db: Database, id: string, body: unknown) {
  const projectId = readProjectId(id);
  const name = readKnowledgeBaseName(body);
  return db.transaction(async (tx) => {
    if (!(await findProject(tx, projectId, "key share"))) {
      throw new ApiError(404, "PROJECT_NOT_FOUND", "Project not found.");
    }
    return insertKnowledgeBase(tx, projectId, name);
  });
}

export async function renameKnowledgeBase(db: Database, id: string, baseId: string, body: unknown) {
  const projectId = readProjectId(id);
  const knowledgeBaseId = readKnowledgeBaseId(baseId);
  const name = readKnowledgeBaseName(body);
  const updated = await updateKnowledgeBaseName(db, projectId, knowledgeBaseId, name);
  if (!updated) {
    throw new ApiError(404, "KNOWLEDGE_BASE_NOT_FOUND", "Knowledge base not found.");
  }
  return updated;
}

export async function deleteKnowledgeBase(db: Database, id: string, baseId: string) {
  const projectId = readProjectId(id);
  const knowledgeBaseId = readKnowledgeBaseId(baseId);
  if (!(await deleteKnowledgeBaseRow(db, projectId, knowledgeBaseId))) {
    throw new ApiError(404, "KNOWLEDGE_BASE_NOT_FOUND", "Knowledge base not found.");
  }
}
