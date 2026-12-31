import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  Packer,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableLayoutType,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import { humanizeMethodologyPhase } from "../consolidation-r1/direct-plan.mjs";

const C={navy:"0B2D4F",navy2:"123F68",blue:"1674E8",teal:"19B7A4",bg:"F4F7FB",text:"10233C",muted:"6F7F92",line:"DFE7F1",soft:"EAF3FF",soft2:"F8FBFE",white:"FFFFFF"};
const FONT="Inter";
const t=v=>String(v??"").trim();
const arr=v=>Array.isArray(v)?v:[];
const grades=v=>arr(v).map(x=>Number(x)).filter(Boolean).map(x=>`${x}.º`).join(", ");
const run=(text,{bold=false,color=C.text,size=18}={})=>new TextRun({text:t(text),font:FONT,bold,color,size});
const p=(text,opts={})=>new Paragraph({children:[run(text,opts)],spacing:{after:100},keepNext:!!opts.keepNext,alignment:opts.align||AlignmentType.LEFT});
const borders={top:{style:BorderStyle.SINGLE,size:5,color:C.line},bottom:{style:BorderStyle.SINGLE,size:5,color:C.line},left:{style:BorderStyle.SINGLE,size:5,color:C.line},right:{style:BorderStyle.SINGLE,size:5,color:C.line},insideHorizontal:{style:BorderStyle.SINGLE,size:5,color:C.line},insideVertical:{style:BorderStyle.SINGLE,size:5,color:C.line}};
function cell(text,{bold=false,fill=C.white,color=C.text,size=16}={}){return new TableCell({children:[p(text,{bold,color,size})],shading:{type:ShadingType.CLEAR,fill},margins:{top:90,bottom:90,left:110,right:110},verticalAlign:VerticalAlign.CENTER});}
function row(values,options=[]){return new TableRow({cantSplit:true,children:values.map((v,i)=>cell(v,options[i]||{}))});}
const DOCX_TABLE_WIDTH=14640;
const NARRATIVE_WIDTHS=[2928,11712];
const ACTIVITY_HEADER_WIDTHS=[11126,3514];

function equalColumnWidths(count){
  if(!Number.isInteger(count)||count<1)return undefined;
  const base=Math.floor(DOCX_TABLE_WIDTH/count);
  const widths=Array(count).fill(base);
  widths[widths.length-1]+=DOCX_TABLE_WIDTH-(base*count);
  return widths;
}

function table(rows,{widths}={}){
  const options={
    rows,
    width:{size:100,type:WidthType.PERCENTAGE},
    borders
  };

  if(Array.isArray(widths)&&widths.length){
    options.columnWidths=widths;
    options.layout=TableLayoutType.FIXED;
  }

  return new Table(options);
}
function heading(text,n){return new Paragraph({children:[run(`${n}. ${text}`,{bold:true,color:C.navy,size:27})],spacing:{before:220,after:100},keepNext:true,border:{left:{style:BorderStyle.SINGLE,size:18,color:C.blue,space:8}}});}
function subheading(text){return new Paragraph({children:[run(text,{bold:true,color:C.blue,size:23})],spacing:{before:180,after:80},keepNext:true});}
function headerRow(labels,fill=C.navy2){return new TableRow({tableHeader:true,cantSplit:true,children:labels.map(x=>cell(x,{bold:true,fill,color:C.white,size:15}))});}
function richCell(children,{fill=C.white,width=null,columnSpan=null}={}){
  const options={
    children:children.length?children:[p("—",{size:16})],
    shading:{type:ShadingType.CLEAR,fill},
    margins:{top:90,bottom:90,left:110,right:110},
    verticalAlign:VerticalAlign.TOP
  };
  if(width)options.width={size:width,type:WidthType.PERCENTAGE};
  if(columnSpan)options.columnSpan=columnSpan;
  return new TableCell(options);
}

function labeledP(label,value,{size=15}={}){
  return new Paragraph({
    children:[
      new TextRun({text:`${label}: `,font:FONT,bold:true,color:C.navy,size}),
      new TextRun({text:t(value),font:FONT,color:C.text,size})
    ],
    spacing:{after:80}
  });
}

function sectionRow(label,content,{fill=C.white}={}){
  const values=arr(content).map(value=>t(value)).filter(Boolean);
  return new TableRow({
    cantSplit:true,
    children:[
      richCell(
        [p(label,{bold:true,color:C.navy,size:15})],
        {fill:C.soft2,width:24}
      ),
      richCell(
        values.length?values.map(value=>p(value,{size:16})):[p("—",{size:16})],
        {fill,width:76}
      )
    ]
  });
}

function activityHeaderRow(activity,activeGrades){
  const gradeText=grades(activeGrades)||grades(activity?.grades)||"Todos";
  return new TableRow({
    tableHeader:true,
    cantSplit:true,
    children:[
      richCell(
        [p(activity?.label||activity?.title||"Actividad",{bold:true,color:C.white,size:16})],
        {fill:C.navy2,width:76}
      ),
      richCell(
        [p(gradeText,{bold:true,color:C.white,size:15})],
        {fill:C.navy2,width:24}
      )
    ]
  });
}

function gradeParticipationTable(activity,activeGrades){
  const participating=new Map(
    arr(activity?.grade_participation)
      .map(row=>[Number(row?.grade),row])
      .filter(([grade])=>Number.isInteger(grade))
  );

  const requested=[...new Set(
    (arr(activeGrades).length?arr(activeGrades):arr(activity?.grades))
      .map(Number)
      .filter(Number.isInteger)
  )].sort((a,b)=>a-b);

  if(!requested.length)return null;

  const width=100/requested.length;

  const titleRow=new TableRow({
    cantSplit:true,
    children:[
      richCell(
        [p("ACTIVIDADES DIFERENCIADAS POR GRADO",{bold:true,color:C.navy,size:17,align:AlignmentType.CENTER})],
        {fill:"FCE2D4",columnSpan:requested.length}
      )
    ]
  });

  const gradeHeader=new TableRow({
    tableHeader:true,
    cantSplit:true,
    children:requested.map(grade=>
      richCell(
        [p(`${grade}.º`,{bold:true,color:C.white,size:16,align:AlignmentType.CENTER})],
        {fill:C.teal,width}
      )
    )
  });

  const gradeDetails=new TableRow({
    children:requested.map(grade=>{
      const g=participating.get(grade);

      if(!g){
        return richCell([
          p("Sin participación registrada en esta actividad.",{
            bold:true,
            color:C.muted,
            size:14
          })
        ],{fill:C.soft2,width});
      }

      const paragraphs=[];

      if(t(g.student_action))
        paragraphs.push(labeledP("Actividad",g.student_action,{size:14}));

      if(t(g.differentiation))
        paragraphs.push(labeledP("Diferenciación",g.differentiation,{size:14}));

      if(t(g.evidence))
        paragraphs.push(labeledP("Evidencia",g.evidence,{size:14}));

      return richCell(paragraphs,{fill:C.white,width});
    })
  });

  return table([titleRow,gradeHeader,gradeDetails],{widths:equalColumnWidths(requested.length)});
}

function activityTables(activity,activeGrades=[]){
  const b=activity||{},e=b.execution;

  if(!e){
    return [
      table([
        headerRow(["Organización","Grados","Actividad / intervención"],C.navy2),
        row([b.label||"Actividad",grades(b.grades)||"Todos",b.narrative||"—"])
      ])
    ];
  }

  const normalizedGrades=[...new Set(
    (arr(activeGrades).length?arr(activeGrades):arr(b.grades))
      .map(Number)
      .filter(Number.isInteger)
  )].sort((a,b)=>a-b);

  const before=[];
  const after=[];

  if(t(b.common_student_action)||t(b.development))
    before.push(sectionRow("Desarrollo:",[
      t(b.common_student_action)||t(b.development)
    ]));

  if(t(e.preparation))
    before.push(sectionRow("Preparación:",[e.preparation]));

  if(t(e.instruction))
    before.push(sectionRow("Consigna:",[e.instruction]));

  if(t(e.grouping))
    before.push(sectionRow("Organización:",[e.grouping]));

  arr(e.student_steps).forEach((step,index)=>{
    if(t(step))
      before.push(sectionRow(`Paso ${index+1}:`,[step]));
  });

  if(t(b.teacher_role))
    before.push(sectionRow("Acción docente:",[b.teacher_role]));

  arr(e.guidance).forEach((value,index)=>{
    if(t(value))
      before.push(sectionRow(`Pregunta o modelado ${index+1}:`,[value]));
  });

  arr(e.resource_use).forEach((r,index)=>{
    const resource=t(r?.resource);
    const use=t(r?.use);

    if(resource||use)
      after.push(sectionRow(`Material ${index+1}:`,[
        [resource,use].filter(Boolean).join(". ")
      ]));
  });

  arr(b.supports).forEach((support,index)=>{
    if(t(support))
      after.push(sectionRow(`Apoyo autorizado ${index+1}:`,[support]));
  });

  if(t(e.contingency))
    after.push(sectionRow("Si no avanza:",[e.contingency]));

  if(t(b.output))
    after.push(sectionRow("Producto:",[b.output]));

  if(t(b.evidence))
    after.push(sectionRow("Evidencia:",[b.evidence]));

  arr(b.assessment_criteria).forEach(criterion=>{
    if(t(criterion))
      after.push(sectionRow("Criterio:",[criterion]));
  });

  arr(b.ltg_use).forEach(u=>{
    const ref=u?.reference||{};

    const identity=[
      t(ref.book),
      t(ref.project),
      ref.grade?`${Number(ref.grade)}.º`:"",
      ref?.pages?.start&&ref?.pages?.end
        ?`pp. ${ref.pages.start}–${ref.pages.end}`
        :""
    ].filter(Boolean).join(" · ");

    const details=[
      identity,
      t(u?.student_action)?`Acción: ${t(u.student_action)}`:"",
      t(u?.moment)?`Momento: ${t(u.moment)}`:"",
      t(u?.purpose)?`Aporte: ${t(u.purpose)}`:""
    ].filter(Boolean);

    after.push(sectionRow("LTG:",details));
  });

  if(t(e.connection))
    after.push(sectionRow("Cierre/conexión:",[e.connection]));

  const result=[
    table([activityHeaderRow(b,normalizedGrades)],{widths:ACTIVITY_HEADER_WIDTHS})
  ];

  if(before.length)result.push(table(before,{widths:NARRATIVE_WIDTHS}));

  const matrix=gradeParticipationTable(b,normalizedGrades);
  if(matrix)result.push(matrix);

  if(after.length)result.push(table(after,{widths:NARRATIVE_WIDTHS}));

  return result;
}
function projectOf(plan){const integrated=plan?.methodology_engine?.integrated_project||{},project=plan?.project||{},teacher=plan?.teacher_presentation||{};return{title:t(project.title)||t(teacher.project_title)||t(integrated.display_title)||t(integrated.title)||"Proyecto multigrado",finalProduct:t(project.final_product)||t(teacher.project_final_product)||t(integrated.collective_product_or_service)||"Producto común del proyecto",mission:t(project.mission)||t(teacher.project_mission)||t(integrated.unifying_mission)||"",contributions:arr(project.grade_contributions).length?arr(project.grade_contributions):arr(integrated.grade_contributions)};}
function sequenceOf(plan){const seq=arr(plan?.project_sequence);if(seq.length)return seq;return arr(plan?.teacher_presentation?.sessions).map((s,i)=>({session_number:Number(s?.session_number||i+1),phase:humanizeMethodologyPhase(t(s?.phase)),purpose:t(s?.purpose),project_advance:t(s?.project_advance),partial_product:t(s?.partial_product),prepares_next:t(s?.prepares_next)}));}
function teacherSessions(plan){const tp=arr(plan?.teacher_presentation?.sessions);if(tp.length)return tp;return arr(plan?.sessions).map((s,i)=>({session_number:Number(s?.session_number||i+1),phase:t(s?.project_stage||s?.methodology_phase),purpose:t(s?.purpose),project_advance:t(s?.project_advance),partial_product:t(s?.partial_product),prepares_next:t(s?.prepares_next),teacher_narrative:t(s?.common_opening),closure_narrative:t(s?.common_closure),activity_blocks:arr(s?.work_moments).flatMap(m=>{const out=[];if(t(m?.direct_teacher_action))out.push({label:"Atención directa",grades:arr(m?.direct_teacher_grades),narrative:t(m.direct_teacher_action)});for(const b of arr(m?.other_blocks))if(t(b?.activity))out.push({label:t(b?.block)||"Trabajo autónomo",grades:arr(b?.grades),narrative:t(b.activity)});return out;})}));}
function contextOf(plan){const req=plan?.request||plan?.input||plan?.planning_context||{};return{context:t(plan?.context)||t(req?.context)||t(req?.school_context)||"",problem:t(plan?.problem)||t(req?.problem)||t(req?.priority_problem)||"",method:t(plan?.methodology_engine?.methodology_primary?.label)||t(plan?.methodology_engine?.methodology_primary?.name)||t(plan?.methodology_engine?.methodology_primary?.id)||t(plan?.methodology)||"",grades:arr(plan?.grades).length?arr(plan.grades):arr(req?.grades),resources:arr(plan?.resources).length?arr(plan.resources):arr(req?.resources)};}
function pdaRows(plan){const candidates=[plan?.selected_pdas,plan?.pda_selection,plan?.pda,plan?.pdas];for(const c of candidates){if(Array.isArray(c)&&c.length)return c.map(x=>({grade:x?.grade||x?.grado||"",field:t(x?.field||x?.campo||""),content:t(x?.content_official||x?.content||""),id:x?.pda_id||x?.id||"",text:x?.pda_official||x?.text||x?.pda||""}));}return[];}

function directModeLabel(mode){
  if(mode==="directo")return "Uso directo";
  if(mode==="adaptado")return "Uso adaptado";
  if(mode==="complementario")return "Uso complementario";
  return "";
}

function spacer(){return new Paragraph({children:[],spacing:{before:60,after:60}});}

function directRotationTables(block){
  // Keep rotation header inside the SAME table as its guidance/autonomous rows (NO w:tblHeader)
  // and keepNext on every header/guidance paragraph so Word never orphans a rotation title
  // at the bottom of a page or repeats Rotation 1 headers on later rotations.
  const headerRowObj=new TableRow({
    cantSplit:true,
    children:[
      richCell([p(block.label||`Rotación ${block.rotation_index||""}`,{bold:true,color:C.white,size:16,keepNext:true})],{fill:C.navy2,width:24}),
      richCell([p(grades(block.grades)||"Todos",{bold:true,color:C.white,size:15,keepNext:true})],{fill:C.navy2,width:76}),
    ]
  });
  const bodyRows=[
    headerRowObj,
    new TableRow({
      cantSplit:true,
      children:[
        richCell([p("Guía docente (atención directa)",{bold:true,color:C.navy,size:15,keepNext:true})],{fill:C.soft2,width:24}),
        richCell([p(block.narrative||"—",{size:16})],{fill:C.white,width:76}),
      ]
    })
  ];
  if(arr(block.active_autonomous).length){
    const lines=block.active_autonomous.map(a=>`${grades(a.grades)} → ${a.mission_id} · ${a.titulo}${a.continuing?" (continúa)":""} (ver ficha abajo)`);
    bodyRows.push(sectionRow("Autónomo simultáneo",lines,{fill:C.soft2}));
  }else if(arr(block.autonomous_grades).length&&t(block.autonomous)){
    bodyRows.push(sectionRow(`Trabajo autónomo simultáneo (${grades(block.autonomous_grades)})`,[block.autonomous],{fill:C.soft2}));
  }
  const ltgs=arr(block.ltg_items);
  for(const item of ltgs){
    const badge=[directModeLabel(item.mode),`${item.grade}.º`,arr(item.pda_ids).join(", ")].filter(Boolean).join(" · ");
    bodyRows.push(sectionRow(`LTG · ${badge}`,[item.usage,`Adaptación: ${item.adaptation}`],{fill:C.white}));
  }
  const out=[spacer(),table(bodyRows,{widths:NARRATIVE_WIDTHS})];

  const tasks=arr(block.direct_tasks);
  if(tasks.length){
    out.push(spacer());
    const taskRows=[headerRow(["Grado y PDA","Actividad","Evidencia específica","Criterio observable","Orientación de retroalimentación"],C.blue)];
    for(const task of tasks){
      const label=`${task.grade}.º`+(arr(task.pda_ids).length?`\n${task.pda_ids.join(", ")}`:"\nSin PDA asociado");
      taskRows.push(row([label,task.accion,task.evidencia,task.criterio,task.retro]));
    }
    out.push(table(taskRows,{widths:[1750,3400,2850,3140,3500]}));
  }
  out.push(spacer());
  return out;
}

function directScheduleMatrix(matrix){
  const rows=[headerRow(["Bloque y tiempo","Atención directa del docente","Trabajo autónomo activo (todos los demás grados)"],C.navy2)];
  for(const m of matrix){
    const blockLabel=m.kind==="rotation"
      ?`${m.label} · ${m.minutes} min\nDirecta: ${grades(m.direct_grades)||"—"}`
      :`${m.label} · ${m.minutes} min`;
    const autoCell=arr(m.autonomous_assignments).length
      ?m.autonomous_assignments.map(a=>`${grades(a.grades)} → ${a.mission_id} · ${a.titulo}${a.continuing?" (continúa)":""}`).join("\n")
      :(t(m.autonomous_summary)||"—");
    rows.push(row([blockLabel,t(m.direct_summary)||"—",autoCell],[
      {bold:true,fill:m.kind==="rotation"?C.soft:C.soft2,color:C.navy,size:15},
      {size:15},
      {fill:m.kind==="rotation"?C.soft2:C.white,size:15}
    ]));
  }
  return [
    spacer(),
    p("Vista rápida de la sesión (Matriz operativa de aula)",{bold:true,color:C.navy,size:17,keepNext:true}),
    table(rows,{widths:[2400,5620,6620]}),
    spacer(),
  ];
}

function directAutonomousMissionTables(missions,sessionNumber){
  const out=[subheading(`Misiones de trabajo autónomo (Sesión ${sessionNumber})`)];
  for(const m of missions){
    const rotText=arr(m.active_rotations).length
      ?`Activa en ${m.active_rotations.length===1?"rotación":"rotaciones"} ${m.active_rotations.join(", ")}`
      :"Complementaria";
    const rows=[
      new TableRow({
        cantSplit:true,
        children:[
          richCell([p(`${m.mission_id} · ${t(m.titulo)||"Misión autónoma"}`,{bold:true,color:C.white,size:15,keepNext:true})],{fill:C.teal,width:24}),
          richCell([p(`${grades(m.grados)||"—"} · ${rotText}`,{bold:true,color:C.white,size:15,keepNext:true})],{fill:C.teal,width:76}),
        ]
      }),
      sectionRow("Agrupamiento",[m.agrupamiento]),
      sectionRow("Consigna concreta",[m.consigna]),
      sectionRow("Materiales",[arr(m.materiales).length?m.materiales.join(" · "):"Materiales disponibles del aula"]),
      t(m.horario_efectivo)
        ?sectionRow("Horario y continuidad (MULTIPLAN)",[m.horario_efectivo])
        :sectionRow("Inicio y continuidad",[m.inicio_y_continuidad]),
      sectionRow("Evidencia esperada",[m.evidencia]),
      sectionRow("Si terminan antes (extensión)",[m.extension]),
      sectionRow("Apoyo para rezago / lectoescritura",[m.apoyo_rezago],{fill:C.soft2}),
    ];
    out.push(spacer(),table(rows,{widths:NARRATIVE_WIDTHS}));
  }
  out.push(spacer());
  return out;
}

export async function createMultiplanDocx(plan){
  const project=projectOf(plan),sequence=sequenceOf(plan),sessions=teacherSessions(plan),ctx=contextOf(plan),pdas=pdaRows(plan),children=[];
  children.push(new Paragraph({children:[run("PLANEACIÓN MULTIGRADO",{bold:true,color:C.text,size:40})],alignment:AlignmentType.CENTER,spacing:{after:40}}));
  children.push(new Paragraph({children:[run("Documento editable · formato Multiplan",{color:C.muted,size:18})],alignment:AlignmentType.CENTER,spacing:{after:200}}));

  const direct=plan?.teacher_presentation?.direct;
  const teacherCount=Number(plan?.teacher_count??plan?.traceability?.teacher_count??0);
  const enrollmentObj=plan?.students_by_grade&&typeof plan.students_by_grade==="object"?plan.students_by_grade:{};
  const totalStudents=ctx.grades.reduce((sum,g)=>sum+(Number(enrollmentObj[g]??enrollmentObj[String(g)]??0)||0),0);
  children.push(heading("Datos generales",1));
  const generalRows=[
    row(["Grados",grades(ctx.grades)||"—","Sesiones",String(sessions.length||sequence.length||"—")],[{bold:true,fill:C.soft,color:C.navy},{},{bold:true,fill:C.soft,color:C.navy},{}]),
    row(["Metodología",ctx.method||"—","Duración",direct?sessions[0].total_minutes+" min por sesión":"Editable en Word"],[{bold:true,fill:C.soft,color:C.navy},{},{bold:true,fill:C.soft,color:C.navy},{}]),
  ];
  if(teacherCount>0||totalStudents>0){
    generalRows.push(row(["Docentes",teacherCount>0?String(teacherCount):"—","Matrícula total",totalStudents>0?`${totalStudents} estudiantes`:"—"],[{bold:true,fill:C.soft,color:C.navy},{},{bold:true,fill:C.soft,color:C.navy},{}]));
  }
  children.push(table(generalRows));

  children.push(heading("Contexto y proyecto común",2));
  const projectRows=[];
  if(ctx.context)projectRows.push(row(["Contexto",ctx.context],[{bold:true,fill:C.soft,color:C.navy},{}]));
  if(ctx.problem)projectRows.push(row(["Situación prioritaria",ctx.problem],[{bold:true,fill:C.soft,color:C.navy},{}]));
  projectRows.push(row(["Nombre del proyecto",project.title],[{bold:true,fill:"E8F8F5",color:C.navy},{fill:"E8F8F5"}]));
  projectRows.push(row(["Producto o servicio esperado",project.finalProduct],[{bold:true,fill:"E8F8F5",color:C.navy},{fill:"E8F8F5"}]));
  if(direct?.beneficiaries)projectRows.push(row(["Destinatarios / beneficiarios",direct.beneficiaries],[{bold:true,fill:C.soft,color:C.navy},{}]));
  if(project.mission)projectRows.push(row(["Misión del proyecto",project.mission],[{bold:true,fill:C.soft,color:C.navy},{}]));
  children.push(table(projectRows));

  if(project.contributions.length){
    children.push(heading("Aportes diferenciados al producto común",3));
    const rs=[headerRow(["Grado","Aporte","Evidencia / importancia"])];
    for(const x of project.contributions)rs.push(row([x.grade?`${Number(x.grade)}.º`:"—",t(x.contribution)||"Aporte al proyecto",t(x.evidence)||t(x.why_it_matters)||"—"]));
    children.push(table(rs));
  }

  let section=project.contributions.length?4:3;
  if(pdas.length){
    children.push(heading("Correspondencia curricular (Contenidos y PDA oficiales)",section++));
    if(direct){
      const rs=[headerRow(["Grado","Campo formativo y contenido oficial","ID","PDA oficial"],C.navy2)];
      for(const x of pdas){
        const contentCell=[x.field,x.content].filter(Boolean).join(" · ")||"—";
        rs.push(row([x.grade?`${Number(x.grade)}.º`:"—",contentCell,x.id||"—",x.text||"—"]));
      }
      children.push(table(rs,{widths:[1000,4540,1900,7200]}));
    }else{
      const rs=[headerRow(["Grado","ID","PDA oficial"],C.navy2)];
      for(const x of pdas)rs.push(row([x.grade?`${Number(x.grade)}.º`:"—",x.id||"—",x.text||"—"]));
      children.push(table(rs));
    }
  }

  if(arr(direct?.curriculum_scope).length){
    children.push(heading("Alcance curricular del proyecto",section++));
    const rs=[headerRow(["Grado / PDA","Aprendizaje trabajado en este proyecto","Continuidad posterior"],C.navy2)];
    for(const sc of direct.curriculum_scope){
      rs.push(row([`${sc.grade}.º · ${sc.pda_id}`,sc.trabajado_en_proyecto,sc.continuidad_posterior]));
    }
    children.push(table(rs,{widths:[2300,6340,6000]}));
  }

  if(sequence.length){
    children.push(heading("Ruta del proyecto",section++));
    const rs=[headerRow(["Sesión","Fase metodológica","Avance esperado","Producto parcial esperado","Continuidad"],C.blue)];
    for(const x of sequence){
      const nextText=t(x.prepares_next)||(Number(x.session_number)<sequence.length?`Enlaza con la sesión ${Number(x.session_number)+1}.`:"Cierra la secuencia con la valoración final prevista.");
      rs.push(row([String(x.session_number||""),humanizeMethodologyPhase(x.phase)||"—",x.project_advance||x.purpose||"—",x.partial_product||x.project_advance||"—",nextText]));
    }
    children.push(table(rs,{widths:[950,2550,3900,3640,3600]}));
  }

  children.push(heading("Desarrollo por sesión",section++));
  for(let i=0;i<sessions.length;i++){
    const s=sessions[i],seq=sequence.find(x=>Number(x.session_number)===Number(s.session_number))||sequence[i]||{};
    children.push(subheading(`Sesión ${s.session_number||i+1}`));
    const nextVal=(()=>{const v=s.prepares_next||seq.prepares_next;if(v===null||v===undefined||v==="")return i<sessions.length-1?`Enlaza con la sesión ${i+2}.`:"Cierra la secuencia con la valoración final prevista.";return /^\d+$/.test(String(v))?`Sesión ${v}`:String(v)})();
    if(direct){
      const phaseText=humanizeMethodologyPhase(s.phase||seq.phase)||"—";
      const purposeText=s.purpose||seq.purpose||"—";
      const partialText=s.partial_product||seq.partial_product||s.project_advance||"—";
      const resText=arr(s.resources).length?s.resources.join(" · "):"—";
      const advanceText=t(s.project_advance||seq.project_advance);
      if(arr(s.schedule_matrix).length){
        const compactRows=[
          row(["Fase metodológica",phaseText,"Propósito",purposeText],[{bold:true,fill:C.soft,color:C.navy},{},{bold:true,fill:C.soft,color:C.navy},{}]),
          row(["Recursos de esta sesión",resText,"Conecta con la siguiente sesión",nextVal],[{bold:true,fill:C.soft,color:C.navy},{},{bold:true,fill:C.soft,color:C.navy},{}]),
        ];
        children.push(table(compactRows,{widths:[2200,5120,2300,5020]}));
        children.push(...directScheduleMatrix(s.schedule_matrix));
      }else{
        const compactRows=[
          row(["Fase metodológica",phaseText,"Propósito",purposeText],[{bold:true,fill:C.soft,color:C.navy},{},{bold:true,fill:C.soft,color:C.navy},{}]),
          row(["Producto parcial esperado",partialText,"Recursos de esta sesión",resText],[{bold:true,fill:C.soft,color:C.navy},{},{bold:true,fill:C.soft,color:C.navy},{}]),
        ];
        children.push(table(compactRows,{widths:[2200,5120,2300,5020]}));
        children.push(spacer());
        const contRows=[sectionRow("Prepara la siguiente sesión",[nextVal])];
        if(advanceText&&advanceText!==partialText)contRows.push(sectionRow("Avance esperado",[advanceText]));
        children.push(table(contRows,{widths:NARRATIVE_WIDTHS}));
      }
    }else{
      const metaRows=[
        row(["Propósito",s.purpose||seq.purpose||"—"],[{bold:true,fill:C.soft,color:C.navy},{}]),
        row(["Fase metodológica",humanizeMethodologyPhase(s.phase||seq.phase)||"—"],[{bold:true,fill:C.soft,color:C.navy},{}]),
        row(["Avance esperado",s.project_advance||seq.project_advance||"—"],[{bold:true,fill:C.soft,color:C.navy},{}]),
        row(["Producto parcial esperado",s.partial_product||seq.partial_product||s.project_advance||"—"],[{bold:true,fill:C.soft,color:C.navy},{}]),
        row(["Prepara la siguiente sesión",nextVal],[{bold:true,fill:C.soft,color:C.navy},{}]),
      ];
      if(arr(s.resources).length){
        metaRows.push(row(["Recursos de esta sesión",s.resources.join(" · ")],[{bold:true,fill:C.soft,color:C.navy},{}]));
      }
      children.push(table(metaRows,{widths:NARRATIVE_WIDTHS}));
    }
    const blocks=arr(s.activity_blocks);
    const structured=blocks.some(b=>b?.execution&&arr(b?.grade_participation).length);

    if(!structured&&s.teacher_narrative&&!(direct&&arr(s.schedule_matrix).length))
      children.push(p(s.teacher_narrative,{size:17}));

    if(structured){
      const nonUse=arr(s.ltg_decisions).filter(d=>t(d?.decision)&&t(d.decision)!=="USE");
      if(nonUse.length){
        const decisionRows=[headerRow(["Decisión LTG","Justificación"],C.navy2)];
        for(const d of nonUse){
          decisionRows.push(row([
            `${t(d.project_id)} · ${t(d.decision)}`,
            t(d.reason)||"—"
          ]));
        }
        children.push(table(decisionRows));
      }
    }

    if(direct){
      for(const b of blocks){
        if(b.kind==="rotation"){
          children.push(...directRotationTables(b));
        }else{
          children.push(subheading(b.label+(b.grades?.length?" · "+grades(b.grades):"")));
          for(const line of String(b.narrative||"").split("\n"))children.push(p(line));
        }
      }
      if(arr(s.autonomous_missions).length){
        children.push(...directAutonomousMissionTables(s.autonomous_missions,s.session_number||i+1));
      }
    }else if(blocks.length){
      for(const b of blocks)
        children.push(...activityTables(b,ctx.grades));
    }

    if(!structured&&s.closure_narrative&&!(direct&&arr(s.schedule_matrix).length))
      children.push(p(s.closure_narrative,{size:17}));
  }

  if(direct){
    children.push(heading("Evaluación formativa",section++));
    const inst=direct.instrument;
    if(inst&&typeof inst==="object"&&Array.isArray(inst.criterios)){
      children.push(p(`${t(inst.titulo)||"Instrumento de evaluación"} (${t(inst.tipo)||"Rúbrica"})`,{bold:true,color:C.navy,size:18}));
      const rubricRows=[headerRow(["Criterio (Grado · PDA)","Inicial","En desarrollo","Logrado","Destacado"],C.navy2)];
      for(const rowItem of inst.criterios){
        const meta=`${rowItem.criterio}\n${grades(rowItem.grados)}${arr(rowItem.pda_ids).length?` · ${rowItem.pda_ids.join(", ")}`:""}`;
        rubricRows.push(row([meta,rowItem.inicial,rowItem.en_desarrollo,rowItem.logrado,rowItem.destacado]));
      }
      children.push(table(rubricRows,{widths:[3440,2800,2800,2800,2800]}));
    }else if(t(inst)){
      children.push(p(inst));
    }
    if(t(direct.impact)){
      children.push(spacer());
      children.push(table([sectionRow("Valoración de impacto y barreras",[direct.impact])],{widths:NARRATIVE_WIDTHS}));
    }
    children.push(subheading("Registro de seguimiento docente (en blanco)"));
    const enrollment=plan?.students_by_grade&&typeof plan.students_by_grade==="object"?plan.students_by_grade:{};
    const trackingRows=[headerRow(["Alumno y grado","Evidencia observada","Nivel alcanzado","Retroalimentación y seguimiento"],C.blue)];
    for(const g of ctx.grades){
      const rawCount=Number(enrollment[g]??enrollment[String(g)]??0);
      const count=Number.isSafeInteger(rawCount)&&rawCount>0?Math.min(rawCount,60):0;
      if(count>0){
        for(let idx=1;idx<=count;idx++){
          trackingRows.push(row([`${g}.º · Estudiante ${idx}\nNombre: ____________`,"","",""]));
        }
      }else{
        trackingRows.push(row([`${g}.º`,"","",""]));
      }
    }
    children.push(table(trackingRows,{widths:[2800,4000,2200,5640]}));
    if(arr(direct.observations).length){
      children.push(subheading("Observaciones y avisos"));
      for(const note of direct.observations)children.push(p(note));
    }
    children.push(p("Docente: _________________________     Firma: _________________________"));
  }
  const hasSessionResources=direct&&sessions.some(s=>arr(s.resources).length>0);
  if(ctx.resources.length&&!hasSessionResources){children.push(heading("Recursos",section++));children.push(table([row(["Recursos disponibles",ctx.resources.join(" · ")],[{bold:true,fill:C.soft,color:C.navy},{}])]));}
  children.push(heading("Observaciones del docente",section));children.push(table([row([" "]),row([" "]),row([" "])]));

  const header=new Header({children:[table([row(["M","Multiplan","Planeación curricular y multigrado"],[{bold:true,fill:C.teal,color:C.white,size:20},{bold:true,fill:C.navy,color:C.white,size:19},{fill:C.navy,color:"C4D5E4",size:14}])]) ]});
  const footer=new Footer({children:[new Paragraph({children:[run("Multiplan · Planea hoy. Enseña mejor mañana.",{color:C.muted,size:14})],alignment:AlignmentType.CENTER})]});
  const doc=new Document({sections:[{properties:{page:{size:{orientation:PageOrientation.LANDSCAPE},margin:{top:600,right:600,bottom:600,left:600}}},headers:{default:header},footers:{default:footer},children}]});
  return Packer.toBuffer(doc);
}

export function docxFilename(plan){const raw=projectOf(plan).title||"Planeacion_Multiplan";const safe=raw.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9_-]+/g,"_").replace(/^_+|_+$/g,"").slice(0,80)||"Planeacion_Multiplan";return `${safe}.docx`;}
