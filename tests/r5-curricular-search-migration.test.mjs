import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("versioned LAB search migration is additive and guards the approved target and catalog", async () => {
  const sql = await readFile("artifacts/r5-curricular-lab-search-v1-proposed.sql", "utf8");
  assert.match(sql, /multiplan\.target_project_ref[^\n]+uttzuegoegquowakyfoh/);
  assert.match(sql, /current_user <> 'postgres'/);
  for (const [table, count] of [["pda",1333],["pda_metadata",1333],["projects_ltg",427],["project_pda",1418]]) {
    assert.match(sql, new RegExp(`count\\(\\*\\) FROM public\\.${table}\\) <> ${count}`));
  }
  for (const fn of ["retrieve_case_candidates_v3_problem_first", "evaluate_pda_relevance_lab_v2", "evaluate_pda_relevance_lab_v3", "evaluate_pda_relevance_lab_v5"]) {
    assert.match(sql, new RegExp(`CREATE FUNCTION public\\.${fn}\\(`));
    assert.match(sql, new RegExp(`REVOKE ALL PRIVILEGES ON FUNCTION public\\.${fn}\\(`));
    assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^\\n]+ TO authenticated`));
  }
  assert.doesNotMatch(sql, /CREATE\s+OR\s+REPLACE/i);
  assert.doesNotMatch(sql, /DROP\s+(TABLE|POLICY)|DISABLE\s+ROW\s+LEVEL\s+SECURITY/i);
  assert.doesNotMatch(sql, /dvcrwzxznuqongutnifn/);
  assert.match(sql, /evaluate_pda_relevance_lab_v4\(smallint\[\],text,text,text,integer,integer,integer\)/);
  assert.match(sql, /projects_for_pda\(text\[\]\)/);
});

test("LAB rollback removes only newly added search RPCs and preserves catalog/R5 data", async () => {
  const sql = await readFile("artifacts/r5-curricular-lab-search-v1-rollback.sql", "utf8");
  assert.match(sql, /multiplan\.target_project_ref[^\n]+uttzuegoegquowakyfoh/);
  assert.match(sql, /current_user <> 'postgres'/);
  assert.equal((sql.match(/DROP FUNCTION IF EXISTS/g) || []).length, 4);
  assert.match(sql, /RESTRICT/);
  assert.doesNotMatch(sql, /DROP\s+(TABLE|SCHEMA)|DELETE\s+FROM|TRUNCATE|UPDATE\s+public\.(plan_runs|pda)/i);
});
