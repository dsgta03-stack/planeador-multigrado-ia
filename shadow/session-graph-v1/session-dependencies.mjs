export const SESSION_DEPENDENCY_POLICY='input_refs admite un insumo del Blueprint autorizado para esta sesión, un activity_key de una actividad anterior de la misma sesión, o session_N:activity_key de una sesión anterior vinculada mediante un artefacto del Blueprint. El consumidor debe usar el resultado. No referencies el futuro, IDs compilados ni actividades ajenas al proyecto.';

export const authoredOutputRef=(sessionNumber,activityKey)=>'session_'+sessionNumber+':'+activityKey;

export function hasSessionArtifactLink(progression,producerNumber,consumerNumber){
 if(!(producerNumber<consumerNumber))return false;
 const producer=progression.find(row=>row.session_number===producerNumber);
 const consumer=progression.find(row=>row.session_number===consumerNumber);
 return !!producer&&!!consumer&&producer.expected_output_artifact_ids.some(id=>consumer.input_artifact_ids.includes(id));
}

export function authoredDependency(sessions,progression,sessionNumber,ref){
 if(typeof ref!=='string')return null;
 const match=/^session_([1-9]\d*):(.+)$/.exec(ref);
 if(!match||!hasSessionArtifactLink(progression,Number(match[1]),sessionNumber))return null;
 return sessions.find(row=>row.session_number===Number(match[1]))?.activities?.find(row=>row.activity_key===match[2])??null;
}

export function laterSessionConsumers(sessions,progression,sessionNumber,activityKey){
 const ref=authoredOutputRef(sessionNumber,activityKey);
 return sessions.filter(row=>hasSessionArtifactLink(progression,sessionNumber,row.session_number))
  .flatMap(row=>(row.activities||[]).filter(activity=>activity.input_refs?.includes(ref))
   .map(activity=>({session_number:row.session_number,activity_key:activity.activity_key})));
}

export function sessionBudgetFits(activities,minutes){
 return activities.every(row=>Number.isInteger(row.minutes)&&row.minutes>0)&&
  activities.reduce((total,row)=>total+row.minutes,0)<=minutes;
}
