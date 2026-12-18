const test = require('node:test');
const assert = require('node:assert/strict');
const { mount } = require('./ui-harness.cjs');
const participants = [
  { id: 'one', name: 'Alba', photoUrl: null, eligible: true, configuredEnabled: false, consent: null, dateOfBirth: null },
  { id: 'two', name: 'Bruno', photoUrl: null, eligible: true },
  { id: 'three', name: 'Carla', photoUrl: null, eligible: true },
  { id: 'blocked', name: 'Diego', photoUrl: null, eligible: false },
];
const groups = [
  { id: 'first', name: 'Infantil', active: true, athleteIds: ['one', 'two', 'blocked'] },
  { id: 'second', name: 'Juvenil', active: true, athleteIds: ['three'] },
  { id: 'empty', name: 'Sin alumnos', active: true, athleteIds: [] },
];
function selectClass(app, name) {
  app.pressText(app.text().includes('Selecciona una clase') ? 'Selecciona una clase' : name === 'Infantil' ? 'Juvenil' : 'Infantil');
  app.render();
  app.pressLabel(name);
  app.render();
}
function pointsButtons(app) {
  return app.nodes().filter(node => node.props?.accessibilityLabel?.startsWith('Puntos para '));
}
test('clase filtra lista y cuadrícula; sin selección no hay alumnos y los no habilitados están bloqueados', () => {
  const app = mount('../GamificationBatch.tsx', { participants, groups, disabled: false, submit: async () => true });
  app.render();
  assert.equal(pointsButtons(app).length, 0);
  selectClass(app, 'Infantil');
  assert.ok(app.text().includes('Puntos internos de clase: no requieren consentimiento'));
  assert.equal(pointsButtons(app).find(node=>node.props.accessibilityLabel==='Puntos para Alba').props.disabled,false);
  assert.deepEqual(pointsButtons(app).map(node => node.props.accessibilityLabel), ['Puntos para Alba', 'Puntos para Bruno', 'Puntos para Diego']);
  assert.equal(pointsButtons(app).find(node => node.props.accessibilityLabel === 'Puntos para Diego').props.disabled, true);
  app.pressLabel('Ver lista'); app.render();
  assert.equal(pointsButtons(app).length, 3);
  selectClass(app, 'Juvenil');
  assert.deepEqual(pointsButtons(app).map(node => node.props.accessibilityLabel), ['Puntos para Carla']);
  app.pressLabel('Juvenil'); app.render(); app.pressLabel('Sin alumnos'); app.render();
  assert.equal(pointsButtons(app).length, 0);
  assert.ok(app.text().includes('Esta clase no tiene alumnos.'));
  app.dispose();
});
test('perfil desactivado explica el bloqueo y solo solicita activación explícita', async () => {
  const enabled = [];
  const roster = participants.map(p => p.id === 'blocked' ? {...p, canEnable:true, blockedReason:'El perfil está desactivado.'} : p);
  const app = mount('../GamificationBatch.tsx', {participants:roster,groups,disabled:false,submit:async()=>true,onEnable:async id=>{enabled.push(id);}});
  app.render(); selectClass(app,'Infantil');
  assert.ok(app.text().includes('El perfil está desactivado.'));
  assert.equal(pointsButtons(app).find(node=>node.props.accessibilityLabel==='Puntos para Diego').props.disabled,true);
  app.pressLabel('Activar gamificación de Diego'); await app.flush();
  assert.deepEqual(enabled,['blocked']);
  app.update({participants:roster.map(p=>p.id==='blocked'?{...p,eligible:true,canEnable:false}:p)});
  assert.equal(pointsButtons(app).find(node=>node.props.accessibilityLabel==='Puntos para Diego').props.disabled,false);
  app.dispose();
});
test('pulsaciones consecutivas mantienen popup y muestran acumulados antes de confirmar', async () => {
  const sent=[];
  const app=mount('../GamificationBatch.tsx',{participants,groups,disabled:false,submit:async actions=>{sent.push(actions);return true;}});
  app.render();selectClass(app,'Infantil');
  app.nodes().find(n=>n.props?.accessibilityLabel==='Seleccionar Bruno').props.onValueChange(true);app.render();
  app.pressLabel('Puntos para Alba');app.render();
  app.pressLabel('+10');app.render();app.pressLabel('+2');app.render();
  assert.ok(app.nodes().some(n=>n.type==='Modal'&&n.props.visible&&JSON.stringify(n).includes('Pendiente para')));
  assert.ok(app.text().includes('Pendiente para Alba: +12 / −0'));
  assert.ok(app.text().includes('Lote pendiente: se sumarán 24 y se restarán 0 puntos.'));
  app.pressLabel('−3');app.render();
  assert.ok(app.text().includes('El motivo es obligatorio al restar.'));
  app.nodes().find(n=>n.props?.accessibilityLabel==='Motivo de los puntos').props.onChangeText('Respetar turnos');app.render();
  app.pressLabel('−3');app.render();
  assert.ok(app.text().includes('Pendiente para Alba: +12 / −3'));
  assert.equal(sent.length,0);
  app.pressLabel('Revisar y confirmar');app.render();
  assert.ok(app.text().includes('Se sumarán 24 y se restarán 6 puntos.'));
  assert.equal(sent.length,0);
  app.pressLabel('Confirmar lote');await app.flush();
  assert.equal(sent[0].length,6);app.dispose();
});
test('cambiar de clase limpia selección, conserva resumen y no puntúa alumnos ocultos', async () => {
  const sent = [];
  const app = mount('../GamificationBatch.tsx', { participants, groups, disabled: false, submit: async (actions, id) => { sent.push({ actions, id }); return true; } });
  app.render(); selectClass(app, 'Infantil');
  app.nodes().find(node => node.props?.accessibilityLabel === 'Seleccionar Bruno').props.onValueChange(true); app.render();
  app.pressLabel('Puntos para Alba'); app.render(); app.pressLabel('+2'); app.render();
  app.pressLabel('Seguir con otros alumnos'); app.render();
  selectClass(app, 'Juvenil');
  app.pressLabel('Puntos para Carla'); app.render(); app.pressLabel('+3'); app.render();
  app.pressLabel('Revisar y confirmar'); app.render();
  assert.ok(app.text().includes('Se sumarán 7 y se restarán 0 puntos.'));
  app.pressLabel('Confirmar lote'); await app.flush();
  assert.deepEqual(sent[0].actions.map(action => [action.athleteId, action.points]), [['two', 2], ['one', 2], ['three', 3]]);
  assert.equal(sent.length, 1);
  app.dispose();
});

test('una sola ventana nativa sirve clase, puntos y resumen sin superposición', () => {
  const app = mount('../GamificationBatch.tsx', {participants, groups, disabled:false, submit:async()=>true});
  const modal = () => app.nodes().filter(n => n.type === 'Modal');
  app.render();
  assert.equal(modal().length, 1); assert.equal(modal()[0].props.visible, false);
  app.pressLabel('Selecciona una clase'); app.render();
  assert.equal(modal().length, 1); assert.equal(modal()[0].props.visible, true);
  app.pressLabel('Infantil'); app.render();
  assert.equal(modal()[0].props.visible, false);
  app.pressLabel('Puntos para Alba'); app.render(); app.pressLabel('+1'); app.render();
  app.pressLabel('Revisar y confirmar'); app.render();
  assert.equal(modal().length, 1); assert.equal(modal()[0].props.visible, true);
  assert.ok(app.text().includes('Resumen antes de confirmar'));
  assert.ok(!app.text().includes('Motivo obligatorio en pérdidas'));
  modal()[0].props.onRequestClose(); app.render();
  assert.equal(modal()[0].props.visible, false);
  app.pressLabel('Puntos para Alba'); app.render();
  assert.ok(app.text().includes('Pendiente para Alba: +1 / −0'));
  app.dispose();
});

test('fallo y excepción conservan lote/UUID; guardado bloquea doble toque y cierre; éxito limpia y permite otro lote', async () => {
  const sent = []; let resolve;
  const app = mount('../GamificationBatch.tsx', {participants, groups, disabled:false, submit:async(actions,id)=>{
    sent.push({actions, id});
    if (sent.length === 1) return false;
    if (sent.length === 2) throw Error('Sin conexión');
    return new Promise(done => {resolve = done;});
  }});
  app.render(); selectClass(app,'Infantil');
  app.pressLabel('Puntos para Alba'); app.render(); app.pressLabel('+10'); app.render();
  app.nodes().find(n=>n.props?.accessibilityLabel==='Motivo de los puntos').props.onChangeText('Cuida los turnos'); app.render();
  app.nodes().find(n=>n.props?.accessibilityLabel==='Avisar a tutores').props.onValueChange(true); app.render();
  app.pressLabel('−2'); app.render(); app.pressLabel('+1'); app.render();
  app.pressLabel('Revisar y confirmar'); app.render();
  assert.ok(app.text().includes('3 acciones')); assert.ok(app.text().includes('Aviso privado'));
  app.pressLabel('Confirmar lote'); await app.flush();
  assert.ok(app.text().includes('No se guardó el lote.'));
  app.nodes().find(n=>n.type==='Modal').props.onRequestClose(); app.render();
  app.pressLabel('Revisar resumen'); app.render(); app.pressLabel('Confirmar lote'); await app.flush();
  assert.ok(app.text().includes('No se guardó el lote.'));
  const confirm = app.nodes().find(n=>n.props?.accessibilityLabel==='Confirmar lote').props.onPress;
  confirm(); confirm(); await app.flush();
  assert.equal(sent.length,3); assert.ok(app.text().includes('Guardando…'));
  app.nodes().find(n=>n.type==='Modal').props.onRequestClose(); app.render();
  assert.equal(app.nodes().find(n=>n.type==='Modal').props.visible,true);
  assert.equal(new Set(sent.map(s=>s.id)).size,1);
  assert.deepEqual(sent[0].actions,sent[2].actions);
  assert.equal(sent[2].actions[1].notifyGuardians,true);
  assert.equal(sent[2].actions[2].notifyGuardians,false);
  resolve(true); await app.flush();
  assert.equal(app.nodes().find(n=>n.type==='Modal').props.visible,false);
  assert.ok(app.text().includes('0 acciones'));
  app.pressLabel('Puntos para Alba'); app.render();
  assert.equal(app.nodes().find(n=>n.props?.accessibilityLabel==='Motivo de los puntos').props.value,'');
  assert.equal(app.nodes().find(n=>n.props?.accessibilityLabel==='Avisar a tutores').props.value,false);
  app.pressLabel('+2'); app.render(); app.pressLabel('Revisar y confirmar'); app.render();
  app.pressLabel('Confirmar lote'); await app.flush();
  assert.notEqual(sent[3].id,sent[0].id); resolve(true); await app.flush(); app.dispose();
});

test('límite de 200 acciones es atómico incluso ante pulsaciones antes de renderizar', () => {
  const app=mount('../GamificationBatch.tsx',{participants,groups,disabled:false,submit:async()=>true});
  app.render();selectClass(app,'Infantil');
  app.nodes().find(n=>n.props?.accessibilityLabel==='Seleccionar Bruno').props.onValueChange(true);app.render();
  app.pressLabel('Puntos para Alba');app.render();
  const add=app.nodes().find(n=>n.props?.accessibilityLabel==='+1').props.onPress;
  for(let i=0;i<101;i++)add();
  app.render();
  assert.ok(app.text().includes('200 acciones'));
  assert.ok(app.text().includes('Máximo 200 acciones por lote.'));
  assert.ok(app.text().includes('Pendiente para Alba: +100 / −0'));
  app.nodes().find(n=>n.type==='Modal').props.onRequestClose();app.render();
  app.pressLabel('Vaciar lote');app.render();assert.ok(app.text().includes('0 acciones'));
  app.dispose();
});

test('refresco posterior al commit conserva componente y clase aunque falle la lectura; cambiar mes reinicia contexto', async()=>{
  let refresh; let loads=0; const posted=[];
  const data={clubId:'club',month:new Date().toISOString().slice(0,7),canManage:true,story:{title:'',content:'',enabled:false,contracted:false},reward:'',groups,participants,ranking:[],guardianLinks:[],ledger:[],messages:[]};
  const app=mount('../GamificationProgram.tsx',{}, {api:{fetchApi:async(path,options)=>{
    if(options){posted.push(JSON.parse(options.body));return {success:true};}
    if(path==='gamification/family')return {children:[]};
    if(++loads===1)return data;
    return new Promise((resolve,reject)=>{refresh={resolve,reject};});
  }}});
  const batch=()=>app.nodes().find(n=>typeof n.type==='function'&&n.type.name==='GamificationBatch');
  app.render();await app.flush();app.pressLabel('Puntos / clasificaciones');await app.flush();const key=batch().props.key;
  const result=batch().props.submit([{athleteId:'one',points:2,reason:'',notifyGuardians:false}],'same-id');
  await app.flush();assert.ok(batch());assert.equal(batch().props.key,key);assert.equal(batch().props.disabled,true);
  refresh.reject(Error('No se pudo actualizar'));assert.equal(await result,true);await app.flush();
  assert.ok(batch());assert.equal(batch().props.key,key);assert.equal(batch().props.disabled,false);
  assert.ok(app.text().includes('Cambios guardados.'));assert.ok(app.text().includes('No se pudo actualizar'));
  assert.equal(posted[0].action,'batch-points');assert.equal(posted[0].requestId,'same-id');
  app.nodes().find(n=>n.props?.accessibilityLabel==='Mes (AAAA-MM)').props.onChangeText('2020-01');app.render();
  assert.equal(batch(),undefined); refresh.resolve({...data,month:'2020-01'});await app.flush();
  assert.notEqual(batch().props.key,key);assert.equal(batch().props.disabled,true);app.dispose();
});

test('Logros y consentimiento selecciona el perfil y desplaza la pantalla a su gestión', async()=>{
  const app=mount('../ClubHub.tsx',{role:'COACH'}, {api:{
    fetchAthletesFromApi:async()=>participants.map(p=>({id:p.id,fullName:p.name})),
    fetchApi:async()=>({data:[],achievements:[],catalog:[],enabled:true,configuredEnabled:true}),
  }});
  app.render();await app.flush();app.pressText('Logros');await app.flush();
  const calls=[];
  app.nodes().find(n=>n.type==='ScrollView'&&n.props.ref).props.ref.current={scrollTo:options=>calls.push(options)};
  app.nodes().find(n=>n.type==='View'&&n.props.onLayout).props.onLayout({nativeEvent:{layout:{y:420}}});
  const program=()=>app.nodes().find(n=>typeof n.type==='function'&&n.type.name==='GamificationProgram');
  program().props.onProfile('two');await app.flush();
  assert.equal(program().props.athleteId,'two');
  assert.ok(app.text().includes('Gamificación · Bruno'));
  app.nodes().find(n=>n.type==='ScrollView'&&n.props.onContentSizeChange).props.onContentSizeChange();
  assert.ok(calls.length>0);assert.ok(calls.every(call=>call.y===420&&call.animated));app.dispose();
});
