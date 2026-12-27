// Lần lượt là 12 câu một lựa chọn, các ý theo đúng ký hiệu in trên giấy và sáu kết quả số.
const KEYS = {
  su: {
    mc: 'ABCDACBDAADC',
    tf: {13: {A:'Đ', B:'S', C:'Đ', D:'S', E:'Đ', G:'Đ', H:'Đ', I:'S'},
         14: {A:'Đ', B:'S', C:'Đ', D:'S', E:'Đ', G:'Đ', H:'S'}},
    short: {}
  },
  dia: {
    mc: 'DABCDDCABBBA',
    tf: {13: {A:'S', B:'Đ', C:'Đ', D:'S', E:'Đ', G:'Đ', H:'S', I:'S'}},
    short: {14:6.1, 15:2.3, 16:1.8, 17:27.7, 18:0.4, 19:66.4}
  }
};
function combinedMap(su,dia){
  const out={};
  for(const [s,values] of Object.entries({su,dia})){
    for(const [id,v] of Object.entries(values))out[s+':'+id]=v;
  }
  return out;
}
function keyMap(subject) {
  if(subject==='gop')return combinedMap(keyMap('su'),keyMap('dia'));
  const out = {}, {mc, tf, short} = KEYS[subject];
  [...mc].forEach((letter,i) => {out[i+1] = letter});
  for (const [n,items] of Object.entries(tf)) {
    for (const [letter,value] of Object.entries(items)) out[n+letter] = value;
  }
  return Object.assign(out, short);
}
function partScore(s,n){return Math.round(500*n/Object.keys(keyMap(s)).length)/100}
function combinedScore(su,dia){
  return Math.round(100*(partScore('su',su)+partScore('dia',dia)))/100;
}
function grade(subject, ans) {
  const entries = Object.entries(keyMap(subject));
  const correct = entries.filter(([id,v]) => ans[id] === v).length;
  const total = entries.length;
  if(subject==='gop'){
    const su=entries.filter(([id,v])=>id.startsWith('su:')&&ans[id]===v).length;
    return {correct,total,score:combinedScore(su,correct-su)};
  }
  return {correct,total,score:Math.round(correct*1000/total)/100};
}
function cleanName(txt) {
  return String(txt || '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N} _.-]/gu,'').trim().replace(/ +/g,' ').slice(0,24).trim();
}

// Cài trên Cloudflare Workers theo dạng module. Dùng riêng một D1 binding có tên DB.
// Thay dòng bên dưới bằng tên miền GitHub Pages của bạn. Không kèm đường dẫn kho.
// Có thể dùng biến môi trường SITE_ORIGIN thay thế.
const WEB_ORIGIN = 'https://buxc6501-rgb.github.io';
const INIT = `CREATE TABLE IF NOT EXISTS sudia9_top (
    subject TEXT NOT NULL,
    player TEXT NOT NULL,
    name TEXT NOT NULL,
    correct INTEGER NOT NULL,
    score REAL NOT NULL,
    sec INTEGER NOT NULL,
    created INTEGER NOT NULL,
    PRIMARY KEY(subject,player)
  )`;
const SAVE = `INSERT INTO sudia9_top (subject,player,name,correct,score,sec,created)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(subject,player) DO UPDATE SET name=excluded.name,correct=excluded.correct,
    score=excluded.score,sec=excluded.sec,created=excluded.created
    WHERE excluded.score > sudia9_top.score
      OR (excluded.score = sudia9_top.score AND excluded.sec < sudia9_top.sec)`;
const ORDER = 'ORDER BY score DESC, sec ASC, created ASC, rowid ASC LIMIT 10';
const TRIM = `DELETE FROM sudia9_top WHERE subject=? AND player NOT IN
   (SELECT player FROM sudia9_top WHERE subject=? ${ORDER})`;
const READ = `SELECT name,correct,score,sec FROM sudia9_top WHERE subject=? ${ORDER}`;

function validInput(s,data) {
  if(!data || typeof data.name!=='string'||!data.name||cleanName(data.name)!==data.name)return false;
  if(!Number.isInteger(data.sec)||data.sec<0||data.sec>31536000)return false;
  const keys=keyMap(s);
  if(!data.answers||typeof data.answers!=='object'||Array.isArray(data.answers))return false;
  if(!Object.keys(data.answers).length||data.name.toLocaleLowerCase('vi')==='khách'||!/[\p{L}\p{N}]/u.test(data.name))return false;
  return Object.entries(data.answers).every(([id,v])=>{
    if(!Object.hasOwn(keys,id))return false;
    if(typeof keys[id]==='number')return typeof v==='number'&&Number.isFinite(v);
    if(/[ABCDEGHI]$/.test(id))return v==='Đ'||v==='S';
    return typeof v==='string'&&/^[ABCD]$/.test(v);
  });
}
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    const origin=request.headers.get('Origin');
    let allowed;
    try {allowed=new URL(env.SITE_ORIGIN||WEB_ORIGIN).origin}
    catch {return new Response('Cần đặt WEB_ORIGIN.',{status:500})}
    const same=origin===url.origin||origin==='https://su-dia-9-bxh.gladpeach512.chatgpt.site';
    const publicRead=request.method==='GET'&&origin&&origin!==allowed&&!same;
    const headers={
      'Content-Type':'application/json; charset=utf-8',
      'Vary':'Origin','Cache-Control':'no-store',
      'Access-Control-Allow-Origin':publicRead?'*':same?origin:allowed,
      'Access-Control-Allow-Headers':'Content-Type',
      'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
      'Access-Control-Max-Age':'600'
    };
    const reply=(obj,status=200)=>new Response(obj===null?null:JSON.stringify(obj),{status,headers});
    if(url.pathname!=='/scores')return reply({message:'Bảng xếp hạng Sử Địa 9',path:'/scores?subject=su'},404);
    if(!publicRead&&!same&&origin!==allowed&&(request.method==='POST'||origin))return reply({error:'Sai tên miền'},403);
    if(request.method==='OPTIONS')return reply(null,204);
    if(!['GET','POST'].includes(request.method))return reply({error:'Sai phương thức'},405);
    const s=url.searchParams.get('subject');
    if(!['su','dia','gop'].includes(s))return reply({error:'Chọn su, dia hoặc gop'},400);
    if(!env.DB)return reply({error:'Thiếu D1 binding DB'},503);
    let data;
    if(request.method==='POST'){
      if(!/^(?:application\/json|text\/plain)(\s*;|$)/i.test(request.headers.get('Content-Type')||''))return reply({error:'Cần JSON'},415);
      if(Number(request.headers.get('Content-Length'))>4096)return reply({error:'Quá dài'},413);
      try{
        const body=await request.text();
        if(body.length>4096)return reply({error:'Quá dài'},413);
        data=JSON.parse(body);
      }catch{return reply({error:'JSON không hợp lệ'},400)}
      if(!validInput(s,data))return reply({error:'Bài làm không hợp lệ'},400);
    }
    try {
      const db=env.DB;
      await db.prepare(INIT).run();
      const read=db.prepare(READ).bind(s);
      if(!data)return reply({rows:(await read.all()).results});
      // Chỉ nhận câu trả lời, tính lại điểm ở máy chủ, bỏ qua điểm gửi kèm.
      const {correct,score}=grade(s,data.answers);
      const player=data.name.toLocaleLowerCase('vi');
      const save=db.prepare(SAVE).bind(s,player,data.name,correct,score,data.sec,Date.now());
      const trim=db.prepare(TRIM).bind(s,s);
      const [, , rows]=await db.batch([save,trim,read]);
      return reply({rows:rows.results});
    }catch{return reply({error:'Không đọc hoặc ghi được cơ sở dữ liệu D1'},500)}
  }
};

