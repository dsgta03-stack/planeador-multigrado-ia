export const METHODS = [
  { id: "abp", label: "Aprendizaje Basado en Problemas", fit: "Problema concreto que requiere comprender causas, formular preguntas, investigar y construir una respuesta o solución fundamentada." },
  { id: "steam", label: "Aprendizaje Basado en Indagación con enfoque STEAM", fit: "Situación que se beneficia de observar, formular preguntas, experimentar, medir, diseñar, construir, comparar evidencias o explicar fenómenos." },
  { id: "aprendizaje_servicio", label: "Aprendizaje Servicio", fit: "Necesidad real y cercana que permite aprender mientras se realiza un servicio útil para otras personas o para la comunidad escolar." },
  { id: "proyectos_comunitarios", label: "Aprendizaje Basado en Proyectos Comunitarios", fit: "Situación colectiva del entorno que requiere participación, acuerdos, acción e intervención comunitaria con un producto o mejora común." },
];

const norm = (x) => String(x ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// This deterministic alternative preserves the existing fallback scoring rules.
export function deterministic(body) {
  const text = norm([body.contexto, body.situacion_problema, body.recursos,
    (body.pdas || []).map((p) => [p.field, p.content, p.pda]).flat().join(" ")].join(" "));
  const score = { abp: 48, steam: 42, aprendizaje_servicio: 38, proyectos_comunitarios: 40 };
  const add = (id, terms, pts = 8) => { for (const term of terms) if (text.includes(norm(term))) score[id] += pts; };
  add("steam", ["experimento", "indagar", "investigar", "medir", "medicion", "diseñar", "disenar", "construir", "prototipo", "fenomeno", "ciencia", "energia", "agua", "suelo", "ambiente"], 7);
  add("aprendizaje_servicio", ["servicio", "ayudar", "apoyar", "beneficiar", "campaÃ±a", "campana", "acompaÃ±ar", "cuidar", "mejorar la escuela"], 8);
  add("proyectos_comunitarios", ["comunidad", "comunitario", "barrio", "localidad", "participacion", "intervencion", "acuerdos", "familias", "entorno comunitario"], 7);
  add("abp", ["problema", "causa", "solucion", "resolver", "por que", "conflicto", "dificultad", "desperdicio", "escasez"], 6);
  const ranking = Object.keys(score).map((id) => ({ id, score: Math.max(0, Math.min(100, score[id])) })).sort((a, b) => b.score - a.score);
  const top = ranking[0];
  return {
    recommended_id: top.id,
    reason: `La situación descrita se ajusta mejor a ${METHODS.find((method) => method.id === top.id)?.label} porque permite organizar el aprendizaje desde la naturaleza del problema, los PDA seleccionados y el tipo de acción esperada.`,
    evidence: ["Se consideró la situación problemática y el contexto.", "Se consideraron los PDA seleccionados y el tipo de experiencia posible.", "La recomendación orienta, pero la decisión final corresponde al docente."],
    ranking: ranking.map((row) => ({ ...row, label: METHODS.find((method) => method.id === row.id)?.label, reason: METHODS.find((method) => method.id === row.id)?.fit })),
    model: "deterministic-methodology-recommender-v1",
    degraded: true,
  };
}
