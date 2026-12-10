import * as THREE from "three";
import { io } from "socket.io-client";

const socket = io();
const canvas = document.querySelector("#game");
const lobby = document.querySelector("#lobby");
const hud = document.querySelector("#hud");
const story = document.querySelector("#story");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x091018);
scene.fog = new THREE.FogExp2(0x091018, 0.018);

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 500);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

scene.add(new THREE.HemisphereLight(0xb9d9dc, 0x17202a, 1.7));
const sun = new THREE.DirectionalLight(0xffdfa5, 2);
sun.position.set(15, 30, 10);
scene.add(sun);

const keys = {};
let room = null;
let selfId = null;
let name = "Wayfinder";
let role = "Vanguard";
let localPlayer = null;
const remotePlayers = new Map();
const interactables = [];

const roleColors = {
  Vanguard: 0xe2af67,
  Phasecaster: 0x78bde2,
  "Rift Runner": 0x91d18b,
  Chronist: 0xb39ce5,
};

const campaign = [
  { title:"The First Signal", place:"Astra Keep", mission:"Reach Greenvale and investigate the ancient beacon.", choices:[
    ["Repair the Archivist relay","Recover the memory record","concord"],["Rescue the Greenvale survivors","Gain local support","corsairs"],["Take Silas's data shard","Expose Concord involvement","hollow"]
  ]},
  { title:"The War of the Ash Plains", place:"Ash Plains", mission:"Secure the war machine beneath the plains.", choices:[
    ["Support the Iron Covenant","Enter through the fortified gate","iron"],["Support the Hollow Choir","Investigate the Warden's origin","hollow"],["Support the Ember Corsairs","Use the hidden Rift route","corsairs"]
  ]},
  { title:"The City Beneath the Ocean", place:"Nereid", mission:"Recover the first Core Seed.", choices:[
    ["Restore Nereid","Free its citizens","concord"],["Extract the Seed","Leave the city behind","iron"],["Merge Nereid's network","Risk machine control","hollow"]
  ], seed:true},
  { title:"The Frozen Archive", place:"Helgard", mission:"Choose whether to trust Empress Veyra.", choices:[
    ["Trust Veyra","Accept her account of Maelin","hollow"],["Trust Maelin's forces","Contain Veyra's mind","concord"],["Listen and inspect both","Delay the final choice","corsairs"]
  ], seed:true},
  { title:"The Garden of Yesterday", place:"Garden of Yesterday", mission:"Recover the third Seed and confront an echo.", choices:[
    ["Preserve the echoes","Restore lost memories","concord"],["Extract the echoes","Weaponize the Garden","iron"],["Leave the paths open","Embrace uncontrolled travel","corsairs"]
  ], seed:true},
  { title:"The False God", place:"Abyssal Foundry", mission:"Decide whether Khal Orun speaks the truth.", choices:[
    ["Confront Khal","Demand proof of his innocence","concord"],["Accept Khal's account","Learn the Umbral Root secret","hollow"],["Use Khal's prison","Plan to control the Lattice","iron"]
  ]},
  { title:"The War for Astra", place:"The Five Battlefronts", mission:"Defend Astra, Nereid, Helgard, Ash Plains, and the Garden.", choices:[
    ["Defend Astra Keep","Hold the Concord capital","concord"],["Save the Nereid network","Prevent total merge","hollow"],["Break Maelin's beacons","Force his forces to retreat","corsairs"]
  ]},
  { title:"The Choice of Worlds", place:"The Prism Below Astra", mission:"Choose what replaces the Lattice.", choices:[
    ["The Restoration","Rebuild the old order","restoration"],["The Union","Merge all five realms","union"],["The Fracture","Destroy the Lattice","fracture"],["The Awakening","Release Khal","awakening"]
  ], ending:true}
];

function makeWorld(chapterIndex) {
  [...scene.children].forEach((child) => {
    if (child.userData.world) scene.remove(child);
  });

  const palette = [0x263a42,0x4a4031,0x19394b,0xb7c8d0,0x4b3b58,0x281b36,0x4c291f,0x3b4048];
  const ground = new THREE.Mesh(
    new THREE.CylinderGeometry(34,36,2,48),
    new THREE.MeshStandardMaterial({ color:palette[chapterIndex], roughness:.9 })
  );
  ground.position.y = -1.1;
  ground.userData.world = true;
  scene.add(ground);

  const beacon = new THREE.Mesh(
    new THREE.OctahedronGeometry(1.2),
    new THREE.MeshStandardMaterial({ color:0x89e0d9, emissive:0x278b89, emissiveIntensity:2 })
  );
  beacon.position.set(0,2,0);
  beacon.userData.world = true;
  beacon.name = "objective";
  scene.add(beacon);
  interactables.length = 0;
  interactables.push(beacon);

  for (let i=0;i<22;i++) {
    const height=2+Math.random()*7;
    const mesh=new THREE.Mesh(
      new THREE.BoxGeometry(2+Math.random()*3,height,2+Math.random()*3),
      new THREE.MeshStandardMaterial({color:palette[chapterIndex]*(.82+Math.random()*.25),roughness:.8})
    );
    const angle=i/22*Math.PI*2;
    const radius=12+Math.random()*15;
    mesh.position.set(Math.cos(angle)*radius,height/2-1,Math.sin(angle)*radius);
    mesh.userData.world=true;
    scene.add(mesh);
  }

  const rift=new THREE.Mesh(
    new THREE.TorusGeometry(8, .16, 8, 64),
    new THREE.MeshBasicMaterial({color:0xb36bd1,transparent:true,opacity:.75})
  );
  rift.position.set(-13,4,-10); rift.rotation.x=Math.PI/2; rift.userData.world=true;
  scene.add(rift);
}

function makePlayer(player) {
  const group=new THREE.Group();
  const body=new THREE.Mesh(
    new THREE.CapsuleGeometry(.55,1.25,4,8),
    new THREE.MeshStandardMaterial({color:roleColors[player.role]||0xcccccc,roughness:.55})
  );
  body.position.y=1.2;
  group.add(body);
  const head=new THREE.Mesh(new THREE.SphereGeometry(.38,16,12),new THREE.MeshStandardMaterial({color:0xd5c2a7}));
  head.position.y=2.55;
  group.add(head);
  group.userData.playerId=player.id;
  scene.add(group);
  return group;
}

function joinReply(result) {
  if (!result.ok) return alert(result.error);
  room=result.room;
  selfId=socket.id;
  lobby.hidden=true;
  hud.hidden=false;
  document.querySelector("#roomCode").textContent=result.code;
  makeWorld(room.chapter-1);
  localPlayer=makePlayer({id:selfId,role});
  localPlayer.position.set((room.players.findIndex(p=>p.id===selfId)-1)*2,0,5);
  syncPlayers(room);
  openChapter(room.chapter-1);
}

function syncPlayers(snapshot) {
  document.querySelector("#players").innerHTML=snapshot.players.map(p=>
    `<div class="player-row" style="color:#${(roleColors[p.role]||0xffffff).toString(16).padStart(6,"0")}">${p.name} · ${p.role}</div>`
  ).join("");

  snapshot.players.forEach(p=>{
    if(p.id===selfId) return;
    if(!remotePlayers.has(p.id)) remotePlayers.set(p.id,makePlayer(p));
  });
  for(const [id,mesh] of remotePlayers) {
    if(!snapshot.players.some(p=>p.id===id)) { scene.remove(mesh); remotePlayers.delete(id); }
  }
}

document.querySelector("#create").onclick=()=>{
  name=document.querySelector("#name").value;
  role=document.querySelector("#role").value;
  socket.emit("create_room",{name,role},joinReply);
};
document.querySelector("#join").onclick=()=>{
  name=document.querySelector("#name").value;
  role=document.querySelector("#role").value;
  socket.emit("join_room",{code:document.querySelector("#code").value,name,role},joinReply);
};

socket.on("room_update",snapshot=>{
  room=snapshot;
  syncPlayers(snapshot);
  if(snapshot.players.length&&document.querySelector("#roomCode")?.textContent) {
    document.querySelector("#chapterTitle").textContent=`Chapter ${snapshot.chapter}: ${campaign[snapshot.chapter-1].title}`;
  }
  if(localPlayer && snapshot.players.find(p=>p.id===selfId)?.chapter===undefined) {}
});

socket.on("player_moved",player=>{
  const mesh=remotePlayers.get(player.id);
  if(mesh) {
    mesh.position.set(player.x,player.y,player.z);
    mesh.rotation.y=player.rotation;
  }
});

function openChapter(index) {
  if(!room)return;
  const data=campaign[index];
  document.querySelector("#chapterTitle").textContent=`Chapter ${index+1}: ${data.title}`;
  document.querySelector("#mission").innerHTML=`<strong>${data.place}</strong><br>${data.mission}`;
  story.hidden=false;
  story.innerHTML=`<div id="storyContent">
    <div class="tag">Chapter ${index+1} · ${data.place}</div>
    <h2>${data.title}</h2>
    <p>${chapterDescription(index)}</p>
    ${data.choices.map((choice,i)=>`<button class="choice" data-index="${i}">${choice[0]}<small>${choice[1]}</small></button>`).join("")}
  </div>`;
  story.querySelectorAll("button").forEach(button=>{
    button.onclick=()=>{
      const choice=data.choices[Number(button.dataset.index)];
      socket.emit("chapter_vote",{choice:choice[0],faction:data.choices[Number(button.dataset.index)][2],seed:data.seed});
      story.hidden=true;
      if(data.ending) socket.emit("set_ending",{ending:{restoration:"The Restoration",union:"The Union",fracture:"The Fracture",awakening:"The Awakening"}[choice[2]]});
    };
  });
}

socket.on("story_choice",payload=>{
  room=payload.room;
  syncPlayers(room);
});

function chapterDescription(index) {
  return [
    "Captain Rhea Voss leads the Wayfinders through the first Rift into Greenvale. The hollow walk beneath a sky split by broken light.",
    "Three factions converge beneath the Ash Plains, and the ancient war machine awakens beneath a Concord security signature.",
    "Nereid waits beneath an endless ocean. Its citizens have stored their memories in a vast city-sized intelligence.",
    "Helgard has imprisoned Empress Veyra. She claims Maelin caused the Sundering; Maelin calls her the mastermind of the Hollow.",
    "Time flows backward in the Garden of Yesterday. Younger echoes reveal that memory loss is the cost of crossing realities.",
    "Below Astra Keep, Khal Orun claims the Lattice is a prison for the Umbral Root—and that Maelin plans to merge with it.",
    "Maelin attacks all five realms at once. Squads defend Astra Keep, Nereid, Helgard, Ash Plains, and the Garden.",
    "The prison is failing. Choose whether to restore the old order, unite every realm, abandon all stability, or awaken Khal."
  ][index];
}

addEventListener("keydown",e=>keys[e.code]=true);
addEventListener("keyup",e=>keys[e.code]=false);

const clock=new THREE.Clock();
let sendTimer=0;
function animate() {
  requestAnimationFrame(animate);
  const dt=Math.min(clock.getDelta(),.05);

  if(localPlayer&&!story.hidden===false) {
    const speed=(role=== "Rift Runner"?9:6)*dt;
    const forward=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0);
    const side=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0);
    if(forward||side) {
      const angle=Math.atan2(side,forward);
      localPlayer.position.x+=Math.sin(angle)*speed;
      localPlayer.position.z+=Math.cos(angle)*speed;
      localPlayer.rotation.y=angle;
    }
    localPlayer.position.x=THREE.MathUtils.clamp(localPlayer.position.x,-29,29);
    localPlayer.position.z=THREE.MathUtils.clamp(localPlayer.position.z,-29,29);

    camera.position.lerp(new THREE.Vector3(localPlayer.position.x,11,localPlayer.position.z+15),.08);
    camera.lookAt(localPlayer.position.x,1.5,localPlayer.position.z);

    sendTimer-=dt;
    if(sendTimer<=0) {
      sendTimer=.05;
      socket.emit("move",{x:localPlayer.position.x,y:localPlayer.position.y,z:localPlayer.position.z,rotation:localPlayer.rotation.y});
    }

    const objective=interactables[0];
    const near=objective&&localPlayer.position.distanceTo(objective.position)<4;
    const prompt=document.querySelector("#prompt");
    prompt.textContent="Press E to open chapter decisions";
    prompt.classList.toggle("visible",!!near);
    if(near&&keys.KeyE&&!story.hidden){}
  }

  scene.traverse(obj=>{ if(obj.name=== "objective") obj.rotation.y+=dt*.8; });
  renderer.render(scene,camera);
}

addEventListener("resize",()=>{
  camera.aspect=innerWidth/innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth,innerHeight);
});

makeWorld(0);
animate();
