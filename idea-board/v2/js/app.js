/* Flamingo operations demo: state, views and actions. Motion lives in motion.js. */
{
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MIN=60000,now=()=>Date.now();
const ETB=s=>(s/100).toLocaleString('en-US',{minimumFractionDigits:s%100?2:0,maximumFractionDigits:2})+' ETB';
const hm=t=>{const d=new Date(t);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')};
const mins=t=>Math.max(0,Math.floor((now()-t)/MIN));
const dur=t=>{const m=mins(t);return m<60?m+' min':Math.floor(m/60)+' h '+(m%60)+' min'};
const DAY0=(()=>{const d=new Date();d.setHours(0,0,0,0);return d})();
const dayName=n=>{const d=new Date(DAY0);d.setDate(d.getDate()+n);return d.toLocaleDateString('en-US',{weekday:'short',day:'numeric',month:'short'})};
const sum=(a,f)=>a.reduce((s,x)=>s+f(x),0);
const rid=p=>p+Math.random().toString(36).slice(2,8).toUpperCase();
const IC={floor:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',tabs:'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM8 8h8M8 12h5',calls:'M6 8a6 6 0 0112 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4',bar:'M5 4h14l-7 8zM12 12v8M8 20h8',kitchen:'M4 12h16M5 12a7 7 0 0114 0M3 16h18M12 5V3',approve:'M4 6h10M4 12h10M4 18h7M15 17l2 2 4-4',payments:'M3 6h18v12H3zM3 10h18M7 15h4',dayclose:'M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z',rooms:'M3 19V7M3 15h18v4M21 15v-3a3 3 0 00-3-3h-8v6M7 12.5a1.5 1.5 0 100-.01',requests:'M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6H3v-6z',lounge:'M4 12V9a2 2 0 012-2h12a2 2 0 012 2v3M3 12h18v5H3zM5 17v2M19 17v2',hk:'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',dash:'M4 20V10M10 20V4M16 20v-7M22 20H2',menu:'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',staff:'M12 11a4 4 0 100-8 4 4 0 000 8M4 21a8 8 0 0116 0',audit:'M6 3h9l4 4v14H6zM9 12h7M9 16h5',out:'M9 4H4v16h5M16 8l4 4-4 4M20 12H9',reset:'M4 4v6h6M5 14a8 8 0 100-4',glass:'M7 3h10l-1 9a4 4 0 01-8 0zM12 16v5M9 21h6',pot:'M4 10h16v3a8 8 0 01-16 0zM2 10h20M9 6c0-1 1-1 1-2M14 6c0-1 1-1 1-2',approvals:'M12 3l8 4v5c0 5-4 8-8 9-4-1-8-4-8-9V7zM9 12l2 2 4-4'};
const ic=(k,c='ic')=>`<svg class="${c}" viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[k]}"/></svg>`;
Object.assign(IC,{search:'M11 18a7 7 0 100-14 7 7 0 000 14M20 20l-4-4',beer:'M6 7h9v12a2 2 0 01-2 2H8a2 2 0 01-2-2zM15 10h2a2 2 0 012 2v3a2 2 0 01-2 2h-2M6 7a3 3 0 013-3 3 3 0 015 0 3 3 0 011 3',cup:'M6 8h12l-1.5 12h-9zM9 8V4h6M5 8h14',bite:'M4 13h16a8 8 0 01-16 0zM8 10l1-3M12 10V6M16 10l-1-3',cake:'M4 21h16M5 21v-7h14v7M12 14V9M10 6a2 2 0 104 0c0-1-2-3-2-3s-2 2-2 3M5 17c2 1 3 1 5 0s3-1 5 0 3 1 4 0',check:'M5 12.5l4.5 4.5L19 7',x:'M6 6l12 12M18 6L6 18',repeat:'M17 2l4 4-4 4M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 01-3 3H3',undo:'M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3',moon:'M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z',sun:'M12 17a5 5 0 100-10 5 5 0 000 10M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',key:'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8',user:'M12 11a4 4 0 100-8 4 4 0 000 8M4 21a8 8 0 0116 0',room:'M4 21V4h12v17M16 8h4v13M2 21h20M12 12v1',cash:'M3 6h18v12H3zM12 15a3 3 0 100-6 3 3 0 000 6M6 9h.01M18 15h.01',card:'M3 6h18v12H3zM3 10h18M7 15h4',phone:'M8 2h8a1 1 0 011 1v18a1 1 0 01-1 1H8a1 1 0 01-1-1V3a1 1 0 011-1zM11 18h2',ticket:'M4 4h16v16l-2.5-1.5L15 20l-3-1.5L9 20l-2.5-1.5L4 20zM8 9h8M8 13h6',cal:'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',info:'M12 22a10 10 0 100-20 10 10 0 000 20M12 16v-5M12 8h.01'});
const CATIC={Breakfast:'sun',Dinner:'pot',Lunch:'bite',Drinks:'cup','Alcohol drinks':'glass','Dessert and cakes':'cake',Cocktails:'glass',Spirits:'glass',Draft:'beer',Beer:'beer',Wine:'glass',Tej:'glass','Soft drinks':'cup','Hot drinks':'cup'};
/* the bartender's categories: by how a drink is poured */
const SCO=['Cocktails','Spirits','Draft','Beer','Wine','Tej','Soft drinks','Hot drinks'];
/* drinks go to the bar, everything else to the kitchen */
const BARC=new Set(['Drinks','Alcohol drinks']);
/* category cards show the photo of one dish from that category */
const CATPIC={Cocktails:'Flamingo spritz',Spirits:'Johnnie Walker Black',Draft:'Habesha',Beer:'St. George',Wine:'Rift Valley red',Tej:'Tej','Soft drinks':'Fresh mango juice','Hot drinks':'Macchiato',Breakfast:'Firfir',Dinner:'Doro wat',Lunch:'Beyaynetu',Drinks:'Fresh mango juice','Alcohol drinks':'Flamingo spritz','Dessert and cakes':'Tiramisu'};
/* menu photos: Wikimedia Commons thumbnails, keyed by dish name. No photo falls back to the category icon. */
const IMG=(B=>Object.fromEntries(Object.entries({'Flamingo spritz':'5/59/Aperol_Spritz_2014a.jpg','Tej sour':'9/96/Whiskey_sour_in_coupe_glass_with_garnishes.jpg','Mojito':'c/c0/MojitoReydelmojito.jpg','Negroni':'2/22/Negroni_on_the_Rocks.jpg','Passion martini':'2/2d/Pornstar_martini_cocktail_-_own_work.jpg','St. George':'9/95/St%2C_George_Beer.webp','Habesha':'6/61/Ethiopian_beer_-_Flickr_-_Dave_Proffer_%285%29.jpg','Walia':'9/97/Bi%C3%A8res_d%27Ethiopie.jpg','Rift Valley red, glass':'c/c0/Red_Wine_Glass.jpg','Tej, bottle':'5/59/Tej%2C_Honey_Wine%2C_Ethiopia_%2813796990915%29.jpg','Fresh mango juice':'9/9a/Glass_of_Mango_Juice.jpg','Macchiato':'a/ae/Caff%C3%A8_macchiato_in_Hotel_Moskva%2C_Belgrade_01.jpg','Beef sambusa, 3':'0/0b/Samboosa.JPG','Chicken wings':'0/00/Chicken_Wings_with_Montreal_Seasoning.jpg','Loaded fries':'0/09/Loaded_fries_food.jpg','Kitfo sliders':'4/49/Kitfo%2C_Ayib_and_Injera.jpg','Special tibs':'2/20/Tibs_and_Injera.jpg','Doro wat':'6/61/Injera_and_doro_wat.jpg','Beyaynetu':'c/ce/Beyaynetu.JPG','Grilled tilapia':'f/fc/Grilled_Tilapia_with_salad_and_shito_on_the_side.jpg','Tiramisu':'0/0d/Tiramisu_dessert.jpg','Fruit platter':'9/94/20241117_Fruit_Platter_anagoria.jpg','Firfir':'b/b8/Firfir.JPG','Ful':'e/e5/Ful_medames.jpg','Enkulal firfir':'1/19/Stir_Fried_Tomatoes_with_Scrambled_Eggs.jpg','Shiro':'9/9a/Taita_and_shiro.jpg','Kitfo':'d/d8/Kitfo_%28Ethiopian_Tartar%29.jpg','Chocolate cake':'e/ef/Piece_of_chocolate_cake_on_a_white_plate_decorated_with_chocolate_sauce.jpg','Cheesecake':'9/9c/Mondays_at_Il_Forno_-_Cheesecake_with_strawberry_sauce.jpg'}).map(([n,f])=>[n,`${B}${f}/330px-${f.split('/')[2]}`])))('https://thumb.wikimedia.org/wikipedia/commons/thumb/');
IMG['Rift Valley red']=IMG['Rift Valley red, glass'];IMG.Tej=IMG['Tej, bottle'];IMG['Habesha draft']=IMG.Habesha;IMG['St. George draft']=IMG['St. George'];
const pic=(x,c='')=>{const u=IMG[x.n]||IMG[x.g];return`<span class="pic ${c}" aria-hidden="true">${ic(CATIC[x.sc]||CATIC[x.c])}${u?`<img src="${u}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`:''}</span>`};
const MAC=/Mac|iPhone|iPad/.test(navigator.platform||navigator.userAgent);
const norm=s=>String(s??'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
function hlt(s,q){s=String(s);const toks=norm(q).split(/\s+/).filter(Boolean),n=norm(s);if(!toks.length||n.length!=s.length)return esc(s);
const m=Array(s.length).fill(0);toks.forEach(t=>{let j=n.indexOf(t);if(j>=0)for(let k=j;k<j+t.length;k++)m[k]=1});
let o='',on=0;for(let k=0;k<s.length;k++){if(m[k]&&!on){o+='<mark>';on=1}if(!m[k]&&on){o+='</mark>';on=0}o+=esc(s[k])}return o+(on?'</mark>':'')}
/* segmented control with a sliding pill: opts are [key,label,small,extra attributes] */
const seg=(opts,cur,a,cls='',lab='')=>`<div class="seg ${cls}" data-pill role="tablist"${lab?` aria-label="${lab}"`:''}><i class="pill" aria-hidden="true"></i>${opts.map(([k,l,sm,x])=>`<button type="button" role="tab" aria-selected="${cur==k}" class="${cur==k?'on':''}" data-a="${a}" data-id="${esc(k)}" ${x||''}>${l}${sm!=null&&sm!==''?`<small>${sm}</small>`:''}</button>`).join('')}</div>`;
const chips=(opts,cur,a)=>`<div class="chipset">${opts.map(([k,l,sm])=>`<button type="button" class="chip ${cur==k?'on':''}" aria-pressed="${cur==k}" data-a="${a}" data-id="${esc(k)}">${l}${sm!=null?` <small>${sm}</small>`:''}</button>`).join('')}</div>`;
const srch=(id,ph,extra='')=>`<div class="srch">${ic('search')}<input id="${id}" type="search" value="${esc(F(id))}" placeholder="${esc(ph)}" autocomplete="off" spellcheck="false" data-live ${extra}></div>`;
const ROLE={admin:'Admin',waiter:'Waiter',bartender:'Bartender',cashier:'Cashier',kitchen:'Kitchen',frontdesk:'Front desk',housekeeping:'Housekeeping'};
IC.orders='M3 3h18v18H3zM8 7v7M12 7v4M16 7v9';IC.take=IC.orders;IC.fold='M15 6l-6 6 6 6';IC.stock='M6 3h12l-1 4H7zM7 7l1 14h8l1-14M9 12h6';IC.list='M4 6h16M4 12h16M4 18h10';IC.bookings=IC.cal;IC.plus='M12 5v14M5 12h14';IC.next='M5 12h14M13 6l6 6-6 6';
/* front-of-house roles work in the full-screen focus shell with two views each; the rest keep the side rail */
const FOCUS={waiter:1,bartender:1,kitchen:1,cashier:1,frontdesk:1};
/* the search palette is for admins (managers); other roles work from their own screen */
const PALR={admin:1};
const NAV={waiter:[['take','Order']],bartender:[['take','Order'],['bar','Pour queue'],['stock','Stock']],cashier:[['orders','Orders'],['payments','Payments']],kitchen:[['kitchen','Cook queue'],['stock','Stock']],frontdesk:[['rooms','Rooms'],['bookings','Bookings']],housekeeping:[['hk','Rooms']],admin:[['dash','Today'],['approvals','Approvals'],['menu','Menu'],['stock','Stock'],['staff','Staff'],['audit','Audit log']]};
/* pages folded into another view: guest calls live in the floor's Needs you strip, day close is a sheet, requests and lounge are Bookings */
const ALIAS={calls:'take',floor:'take',requests:'bookings',lounge:'bookings'};
const TITLE={stock:'Stock',take:'Order',tabs:'Open tabs',bar:'Pour queue',kitchen:'Cook queue',orders:'Orders',payments:'Payments today',rooms:'Rooms',bookings:'Bookings',hk:'Room status',dash:'Today at Flamingo',approvals:'Discounts to approve',menu:'Menu',staff:'Staff',audit:'Audit log'};
const RT={std:['Standard double',280000,2],dlx:['Deluxe king',380000,2],ste:['Flamingo suite',650000,4]};
const SECS=['Lounge','VIP','Terrace','Bar'];
let S;
function seed(){
const t=now(),m=n=>t-n*MIN;
const menu=[['Breakfast',[['Chechebsa',28000,'Torn flatbread fried in spiced butter, honey','House'],['Firfir',30000,'Injera tossed in berbere sauce and butter','Spicy'],['Ful',26000,'Mashed fava beans, egg, tomato, warm bread','Vegan'],['Enkulal firfir',32000,'Scrambled eggs, onion, tomato, green pepper'],['Fatira',35000,'Flaky layered pastry, egg, honey']]],['Dinner',[['Special tibs',65000,'Sautéed beef, onion, rosemary, injera','Spicy'],['Doro wat',72000,'Slow chicken stew, egg, injera','Spicy'],['Grilled tilapia',60000,'Whole lake fish, lemon, awaze'],['Kitfo',70000,'Spiced minced beef, ayib, gomen, injera']]],['Lunch',[['Beyaynetu',48000,'Fasting platter of seven stews on injera','Vegan'],['Shiro',38000,'Chickpea stew, garlic, injera','Vegan'],['Beef sambusa, 3',22000,'Spiced beef, crisp pastry, awaze dip'],['Chicken wings',48000,'Berbere glaze, cooling yogurt','Spicy'],['Loaded fries',26000,'Fries, cheese, mitmita mayo'],['Kitfo sliders',52000,'Spiced minced beef, ayib, gomen, soft buns']]],['Drinks',[['Ambo water',6000,'Sparkling mineral water, 500 ml bottle',0,{sc:'Soft drinks',src:'ambo',ml:500}],['Coca-Cola',8000,'330 ml glass bottle',0,{sc:'Soft drinks',src:'coke',ml:330}],['Fresh mango juice',15000,'Pressed to order',0,{sc:'Soft drinks'}],['Spris',12000,'Layered avocado, mango and papaya juice',0,{sc:'Soft drinks'}],['Macchiato',7000,'Espresso, a little milk',0,{sc:'Hot drinks'}],['Jebena buna',9000,'Ethiopian coffee from the clay pot, three rounds',0,{sc:'Hot drinks'}]]],['Alcohol drinks',[['Flamingo spritz',42000,'Aperol, passion fruit, prosecco, soda','House',{sc:'Cocktails',rx:[['aperol',60],['pros',90]]}],['Tej sour',36000,'Honey wine, lemon, egg white, bitters',0,{sc:'Cocktails',rx:[['tej',90]]}],['Mojito',38000,'White rum, lime, mint, soda',0,{sc:'Cocktails',rx:[['rum',50]]}],['Negroni',45000,'Gin, Campari, sweet vermouth',0,{sc:'Cocktails',rx:[['gin',30],['campari',30],['verm',30]]}],['Passion martini',48000,'Vodka, passion fruit, vanilla, prosecco side',0,{sc:'Cocktails',rx:[['vod',45],['pros',60]]}],['Johnnie Walker Black',0,'Blended Scotch, 12 years',0,{sc:'Spirits',src:'jwb',sv:[['Single',40,45000],['Double',80,85000],['Bottle',750,950000]]}],['Johnnie Walker Red',0,'Blended Scotch',0,{sc:'Spirits',src:'jwr',sv:[['Single',40,30000],['Double',80,56000],['Bottle',750,600000]]}],['Hennessy VS',0,'Cognac',0,{sc:'Spirits',src:'hen',sv:[['Single',40,60000],['Double',80,115000],['Bottle',700,1200000]]}],['Gordon\'s gin',0,'London dry gin, with tonic on request',0,{sc:'Spirits',src:'gin',sv:[['Single',40,28000],['Double',80,52000],['Bottle',750,500000]]}],['Smirnoff vodka',0,'Triple distilled vodka',0,{sc:'Spirits',src:'vod',sv:[['Single',40,25000],['Double',80,47000],['Bottle',750,450000]]}],['Jägermeister',0,'Herbal liqueur, served ice cold',0,{sc:'Spirits',src:'jag',sv:[['Shot',40,35000],['Bottle',700,550000]]}],['Habesha draft',0,'Ethiopian lager on tap',0,{sc:'Draft',src:'hdr',sv:[['Glass',330,9000],['Pint',500,13000],['Jug',1500,36000]]}],['St. George draft',0,'Ethiopian lager on tap',0,{sc:'Draft',src:'sdr',sv:[['Glass',330,9000],['Pint',500,13000],['Jug',1500,36000]]}],['St. George',12000,'Ethiopian lager, 330 ml bottle',0,{sc:'Beer',src:'stg',ml:330}],['Habesha',12000,'Ethiopian lager, 330 ml bottle',0,{sc:'Beer',src:'hab',ml:330}],['Walia',12000,'Ethiopian lager, 330 ml bottle',0,{sc:'Beer',src:'wal',ml:330}],['Heineken',18000,'Imported lager, 330 ml bottle',0,{sc:'Beer',src:'hei',ml:330}],['Rift Valley red',0,'Ethiopian red, Ziway',0,{sc:'Wine',src:'rvr',sv:[['Glass',150,30000],['Bottle',750,135000]]}],['Gouder red',0,'Ethiopian red, Awash winery',0,{sc:'Wine',src:'gou',sv:[['Glass',150,22000],['Bottle',750,95000]]}],['Prosecco',0,'Italian sparkling, extra dry',0,{sc:'Wine',src:'pros',sv:[['Glass',125,35000],['Bottle',750,160000]]}],['Tej',0,'House honey wine, from the barrel',0,{sc:'Tej',src:'tej',sv:[['Berele',330,18000],['Bottle',750,45000]]}]]],['Dessert and cakes',[['Tiramisu',28000,'Ethiopian coffee, mascarpone'],['Chocolate cake',30000,'Dark chocolate layers, ganache'],['Cheesecake',32000,'Baked, passion fruit glaze'],['Fruit platter',35000,'Mango, papaya, pineapple, banana','Vegan']]]];
let id=0;const M=[];/* a drink with serves becomes one menu entry per serve (Johnnie Walker Black · Single, · Double, · Bottle), grouped by g */
menu.forEach(([c,l],ci)=>l.forEach(([n,p,d,tag,o={}])=>{const base={c,d,tag:tag||undefined,sc:o.sc,stn:BARC.has(c)?'bar':'kitchen'};
if(o.sv)o.sv.forEach(([sv,ml,pp])=>M.push({...base,id:++id,n:n+' · '+sv,g:n,sv,ml,p:pp,src:o.src,ok:true}));
else M.push({...base,id:++id,n,p,src:o.src,ml:o.ml,rx:o.rx,ok:n!='Kitfo sliders'})}));

const MA={'Rift Valley red, glass':'Rift Valley red · Glass','Tej, bottle':'Tej · Bottle'},mi=n=>M.find(x=>x.n==(MA[n]||n)).id;
const tables=[['L1','Lounge',4,'round',5,10,19,30],['L2','Lounge',4,'round',29,10,19,30],['L3','Lounge',6,'round',53,10,19,30],['L4','Lounge',4,'round',5,58,19,30],['L5','Lounge',4,'round',29,58,19,30],['L6','Lounge',6,'round',53,58,19,30],['V1','VIP',8,'booth',6,14,40,34],['V2','VIP',10,'booth',54,14,40,34],['T1','Terrace',4,'sq',5,26,17,34],['T2','Terrace',4,'sq',28,26,17,34],['T3','Terrace',4,'sq',51,26,17,34],['T4','Terrace',2,'sq',74,26,17,34],['B1','Bar',2,'round',10,56,15,30],['B2','Bar',2,'round',33,56,15,30],['B3','Bar',2,'round',56,56,15,30]].map(([id,s,seats,sh,x,y,w,h])=>({id,s,seats,sh,x,y,w,h,n:s+' '+id.slice(1)}));
const R=(items,st,tix,at,why)=>({id:'r'+(++S.seq.r),items:items.map(([n,q])=>({m:mi(n),q})),st,tix:tix||[],at,why});
const K=(stn,no,st,at,items)=>({id:(stn=='bar'?'B-':'K-')+no,stn,st,at,poured:st!='preparing',items:items.map(([n,q])=>({m:mi(n),q}))});
S={u:'W1',v:'take',btab:null,rmDay:0,rmf:'all',skf:'all',kbc:{'kitchen:served':true,'bar:served':true,'hk:occ':true},sec:'Lounge',bill:null,tbl:null,cat:null,pane:'menu',modal:null,f:{},pay:null,pop:false,qr:'L2',theme:S?.theme||'auto',pal:false,pi:0,recent:[],hl:null,err:null,rj:null,pmf:'All',auf:'All',mcat:'All',gcat:null,ow:'All',ocol:'pend',
seq:{b:2033,r:0,B:48,K:23},limit:20000,
staff:[['A1','Selam Haile','admin','selam@flamingo.et'],['W1','Abel Tesfaye','waiter','abel@flamingo.et'],['W2','Hana Girma','waiter','hana@flamingo.et'],['W3','Mahlet Asfaw','waiter','mahlet@flamingo.et'],['W4','Yonatan Desta','waiter','yonatan@flamingo.et'],['W5','Eden Worku','waiter','eden@flamingo.et'],['W6','Nahom Tefera','waiter','nahom@flamingo.et'],['X1','Liya Mekonnen','bartender','liya@flamingo.et'],['C1','Dawit Bekele','cashier','dawit@flamingo.et'],['K1','Meron Alemu','kitchen','meron@flamingo.et'],['F1','Ruth Assefa','frontdesk','ruth@flamingo.et'],['H1','Kebede Tadesse','housekeeping','kebede@flamingo.et']].map(([id,n,r,e])=>({id,n,r,e,off:false})),
menu:M,tables,asg:{L2:'W1',L1:'W2',L4:'W3',T2:'W4',T3:'W5',V2:'W6'},
bills:[],notes:[],calls:[{t:'L2',at:m(1)}],inbox:[],seen:{},nf:'all',payments:[],audit:[],
day:{opened:t-10*60*MIN,float:200000},
res:[{id:'R1',n:'Saba Girma',ph:'0911 555 778',g:6,t:'V1',at:t+50*MIN,st:'booked'},{id:'R2',n:'Natnael Desta',ph:'0912 555 402',g:4,t:'L5',at:t+95*MIN,st:'booked'}],
rooms:[['101','std','occ'],['102','std','dirty'],['103','std','ready'],['104','std','cleaning'],['105','std','occ'],['106','std','ready'],['107','std','occ'],['108','std','ready'],['109','std','dirty'],['110','std','ready'],['201','dlx','occ'],['202','dlx','ready'],['203','dlx','ooo','Air conditioning not cooling'],['204','dlx','occ'],['205','dlx','ready'],['206','dlx','occ'],['207','dlx','ready'],['208','dlx','ready'],['301','ste','occ'],['302','ste','ready'],['303','ste','occ'],['304','ste','ready']].map(([no,type,st,note])=>({no,type,st,note})),
stays:[],requests:[{id:'Q1',k:'room',n:'Sara Mulugeta',ph:'0911 555 014',type:'dlx',in:8,out:10,g:2,note:'Arriving late, around 22:00',at:m(130)},{id:'Q2',k:'lounge',n:'Yared Kebede',ph:'0912 555 330',day:1,time:'21:00',g:8,sec:'VIP',note:'Birthday, would like the corner booth',at:m(310)}]};
const B=(o)=>{const b=Object.assign({id:'F-'+(++S.seq.b),open:true,disc:[],split:{mode:'whole',n:2,as:{}},guests:0},o);S.bills.push(b);return b};
/* bills already paid and closed earlier this business day: one round, served, then paid */
let bq=29,kq=9;const stnOf=n=>M.find(x=>x.n==(MA[n]||n)).stn;
const PB=(o,ago,its,mth,ref,tip,pct)=>{const at=m(ago+(o.tab?28:52)),bar=its.filter(([n])=>stnOf(n)=='bar'),kit=its.filter(([n])=>stnOf(n)=='kitchen'),tix=[];
if(bar.length)tix.push(K('bar',++bq,'served',at,bar));if(kit.length)tix.push(K('kitchen',++kq,'served',at,kit));
const b=B(Object.assign({opened:at-4*MIN},o,{rounds:[R(its,'approved',tix,at)]}));b.rounds[0].sent=at-MIN;
if(pct)b.disc.push({id:rid('D'),kind:'pct',val:pct,by:'C1',reason:'Regular guest',st:'ok'});
const mo=money(b),bn=sum(mo.units.filter(u=>M_(u.m).stn=='bar'),u=>u.net);b.open=false;b.closed=m(ago);
S.payments.push({id:rid('P'),bill:b.id,part:0,label:label(b),amt:mo.total,tip,m:mth,ref,by:o.owner,at:m(ago),bar:Math.round(mo.total*bn/(sum(mo.units,u=>u.net)||1)),sec:o.tab?'Bar':tableOf(o.t).s});return b};
PB({t:'T3',owner:'W2',guests:4},190,[['Beyaynetu',1],['Special tibs',1],['Beef sambusa, 3',1],['Habesha',2],['Fresh mango juice',2]],'Telebirr','TLB-8K21QX',10000);
PB({t:'L6',owner:'W2',guests:6},160,[['Doro wat',2],['Tiramisu',2],['Flamingo spritz',4],['Ambo water',2]],'Card','POS 441902',30000,10);
PB({tab:'Kidus',owner:'X1'},140,[['St. George',6]],'Cash','',0);
PB({t:'T1',owner:'W1',guests:2},120,[['Chicken wings',1],['Walia',2],['Spris',2]],'Cash','',5000);
PB({t:'V2',owner:'W2',guests:10},95,[['Special tibs',4],['Grilled tilapia',3],['Loaded fries',3],['Beef sambusa, 3',3],['Fruit platter',1],['Tej, bottle',4],['Passion martini',6],['Ambo water',8]],'CBE Birr','CBE-77310A',100000);
PB({t:'L3',owner:'W1',guests:4},70,[['Special tibs',1],['Negroni',2],['Tej sour',2],['St. George',2],['Macchiato',1]],'Room 101','Folio',0);
PB({tab:'Liya G.',owner:'X1'},55,[['Flamingo spritz',1],['Ambo water',1]],'Cash','',0);
PB({t:'L5',owner:'W2',guests:4},30,[['Chicken wings',2],['Habesha',4],['Rift Valley red, glass',2]],'Telebirr','TLB-9QZ004',20000);
B({t:'L2',owner:'W1',opened:m(74),guests:4,rounds:[R([['Flamingo spritz',2],['St. George',2],['Chicken wings',1]],'approved',[K('bar',40,'served',m(68),[['Flamingo spritz',2],['St. George',2]]),K('kitchen',19,'served',m(68),[['Chicken wings',1]])],m(68)),R([['Passion martini',2],['Loaded fries',1]],'approved',[K('bar',44,'ready',m(9),[['Passion martini',2]]),K('kitchen',20,'served',m(9),[['Loaded fries',1]])],m(9))]});
B({t:'L4',owner:'W3',opened:m(22),guests:3,rounds:[R([['Negroni',2],['Chicken wings',1],['Ambo water',2]],'pending',[],m(4))]});
B({t:'L1',owner:'W2',opened:m(40),guests:2,rounds:[R([['Special tibs',1],['Doro wat',1],['Tej sour',2]],'approved',[K('kitchen',21,'preparing',m(16),[['Special tibs',1],['Doro wat',1]]),K('bar',45,'preparing',m(3),[['Tej sour',2]])],m(16)),R([['Mojito',2],['Fresh mango juice',1]],'pending',[],m(2))]});
B({t:'T2',owner:'W4',opened:m(95),guests:4,rounds:[R([['Beyaynetu',2],['Habesha',4],['Fresh mango juice',1]],'approved',[K('kitchen',17,'served',m(88),[['Beyaynetu',2]]),K('bar',38,'served',m(88),[['Habesha',4],['Fresh mango juice',1]])],m(88))]});
B({tab:'Yonas',owner:'X1',opened:m(50),rounds:[R([['St. George',3]],'approved',[K('bar',41,'served',m(48),[['St. George',3]])],m(48)),R([['Negroni',1]],'approved',[K('bar',46,'preparing',m(1),[['Negroni',1]])],m(1))]});
B({t:'T3',owner:'W5',opened:m(30),guests:4,rounds:[R([['Grilled tilapia',1],['Beef sambusa, 3',2],['Fresh mango juice',2]],'approved',[K('kitchen',22,'preparing',m(10),[['Grilled tilapia',1],['Beef sambusa, 3',2]]),K('bar',47,'ready',m(10),[['Fresh mango juice',2]])],m(10))]});
B({t:'V2',owner:'W6',opened:m(12),guests:8,rounds:[R([['Special tibs',2],['Loaded fries',2],['Tej, bottle',2]],'approved',[K('kitchen',23,'preparing',m(4),[['Special tibs',2],['Loaded fries',2]]),K('bar',43,'served',m(4),[['Tej, bottle',2]])],m(4))]});
B({tab:'Dawit',owner:'X1',opened:m(25),rounds:[R([['Johnnie Walker Black · Double',2],['Ambo water',1]],'approved',[K('bar',48,'preparing',m(2),[['Johnnie Walker Black · Double',2],['Ambo water',1]])],m(2))]});
const tab=B({tab:'Marta and friends',owner:'X1',opened:m(18),rounds:[R([['Kitfo sliders',2],['Mojito',3]],'rejected',[],m(12),'Item unavailable: Kitfo sliders')]});
S.notes=[];S.seq.n=1;
/* bar stock. size and open in ml; full = sealed units; par = units to keep; std = the serve used to count yield; loss = foam and line waste on draft */
S.stock=[['jwb','Johnnie Walker Black','Spirits','bottle',750,410,5,3],['jwr','Johnnie Walker Red','Spirits','bottle',750,620,8,4],['hen','Hennessy VS','Spirits','bottle',700,180,2,2],
['gin','Gordon\'s gin','Spirits','bottle',750,300,4,3,0,'Gin'],['vod','Smirnoff vodka','Spirits','bottle',750,520,6,3,0,'Vodka'],['rum','Bacardi white rum','Spirits','bottle',750,240,3,2,0,'Rum'],
['jag','Jägermeister','Spirits','bottle',700,350,2,2],['aperol','Aperol','Spirits','bottle',700,90,1,2,60,'Aperol','spritz measure'],['campari','Campari','Spirits','bottle',750,120,0,1,30,'Campari','negroni measure'],
['verm','Martini Rosso vermouth','Spirits','bottle',1000,600,1,1,30,'Vermouth','negroni measure'],
['pros','Prosecco','Wine','bottle',750,375,9,6,125,'Prosecco','glass'],['rvr','Rift Valley red','Wine','bottle',750,450,11,6,150,0,'glass'],['gou','Gouder red','Wine','bottle',750,0,14,6,150,0,'glass'],
['tej','House tej','Tej','jerrycan',20000,7300,1,1,330,'Tej','berele'],
['hdr','Habesha draft','Draft','keg',50000,9200,2,1,500,0,'pint',.12],['sdr','St. George draft','Draft','keg',30000,21400,1,1,500,0,'pint',.12],
['stg','St. George','Beer','bottle',330,0,86,48,330,0,'bottle',0,24],['hab','Habesha','Beer','bottle',330,0,52,48,330,0,'bottle',0,24],['wal','Walia','Beer','bottle',330,0,31,48,330,0,'bottle',0,24],['hei','Heineken','Beer','bottle',330,0,40,24,330,0,'bottle',0,24],
['coke','Coca-Cola','Soft','bottle',330,0,60,24,330,0,'bottle',0,24],['ambo','Ambo water','Soft','bottle',500,0,70,24,500,0,'bottle',0,24]]
.map(([id,n,kind,unit,size,open,full,par,std,sh,stdL,loss,cs])=>({id,n,kind,unit,size,open,full,par,std:std||40,sh:sh||n,stdL:stdL||'single',loss:loss||0,case:cs||1,pack:!!cs,stn:'bar',bu:'ml',cu:'case'}));
/* kitchen stock. Base unit g or pieces; a portion is what one dish takes. Injera, eggs, fish and buns are counted one by one */
S.stock.push(...[['beef','Beef, lean','Meat','kg pack',1000,650,9,5,250,'g'],['chicken','Chicken, cut in 12','Meat','bird',12,7,4,3,2,'pc'],['wings','Chicken wings','Meat','2 kg bag',2000,1200,3,2,400,'g'],
['tilapia','Tilapia, whole','Fish','fish',1,0,14,10,1,'pc',10,'delivery'],
['onion','Red onion','Produce','10 kg sack',10000,4200,1,1,100,'g'],['tomato','Tomatoes','Produce','5 kg crate',5000,1800,1,1,100,'g'],['potato','Potatoes','Produce','25 kg sack',25000,6000,1,1,300,'g'],['fruit','Mixed fruit','Produce','5 kg crate',5000,2500,1,1,500,'g'],
['eggs','Eggs','Dairy and eggs','egg',1,0,84,60,1,'pc',30,'tray'],['niter','Niter kibbeh','Dairy and eggs','2 kg tub',2000,800,2,2,40,'g'],['ayib','Ayib','Dairy and eggs','1 kg tub',1000,300,1,2,80,'g'],['cheese','Cheese','Dairy and eggs','1 kg block',1000,500,1,1,60,'g'],
['injera','Injera','Injera and bread','injera',1,0,140,80,2,'pc',50,'batch'],['buns','Slider buns','Injera and bread','bun',1,0,36,24,3,'pc',24,'bag'],
['flour','Wheat flour','Dry goods','25 kg sack',25000,9000,1,1,150,'g'],['fava','Fava beans','Dry goods','5 kg bag',5000,2100,2,1,200,'g'],['lentil','Red lentils','Dry goods','5 kg bag',5000,3300,1,1,100,'g'],['peas','Split peas','Dry goods','5 kg bag',5000,2900,1,1,100,'g'],
['shiro','Shiro powder','Spices','1 kg pack',1000,400,3,3,80,'g'],['berbere','Berbere','Spices','1 kg pack',1000,350,2,2,30,'g'],['mitmita','Mitmita','Spices','500 g pack',500,120,1,1,5,'g'],
['tira','Tiramisu','Desserts','tray of 12',12,5,1,1,1,'pc'],['choc','Chocolate cake','Desserts','cake of 12',12,8,1,1,1,'pc'],['chees','Cheesecake','Desserts','cake of 12',12,2,0,1,1,'pc']]
.map(([id,n,kind,unit,size,open,full,par,std,bu,cs,cu])=>({id,n,kind,unit,size,open,full,par,std,sh:n,stdL:'portion',loss:0,case:cs||1,cu:cu||'case',pack:!!cs,stn:'kitchen',bu})));
/* what each dish takes from the kitchen */
const KRX={Chechebsa:[['flour',150],['niter',30]],Firfir:[['injera',2],['berbere',10],['niter',20]],Ful:[['fava',200],['eggs',1],['tomato',50]],'Enkulal firfir':[['eggs',3],['onion',80],['tomato',100]],Fatira:[['flour',150],['eggs',2]],
'Special tibs':[['beef',250],['onion',100],['injera',2]],'Doro wat':[['chicken',2],['eggs',1],['onion',300],['berbere',30],['niter',40],['injera',2]],'Grilled tilapia':[['tilapia',1]],Kitfo:[['beef',250],['niter',40],['mitmita',5],['ayib',80],['injera',1]],
Beyaynetu:[['lentil',100],['peas',100],['injera',3]],Shiro:[['shiro',80],['injera',2]],'Beef sambusa, 3':[['beef',120],['flour',90]],'Chicken wings':[['wings',400]],'Loaded fries':[['potato',300],['cheese',60]],'Kitfo sliders':[['beef',180],['buns',3],['ayib',60]],
Tiramisu:[['tira',1]],'Chocolate cake':[['choc',1]],Cheesecake:[['chees',1]],'Fruit platter':[['fruit',500]]};
S.menu.forEach(x=>{if(KRX[x.n])x.rx=KRX[x.n]});
S.pours=[];
S.bills.forEach(b=>b.rounds.forEach(r=>r.tix.forEach(k=>{if(k.id=='B-45'||k.id=='K-21')k.rush=m(1)})));
/* notification history from earlier in the shift, so the center has something to look back on */
S.seq.i=0;const NH=(to,kind,t,s,ago,a,id)=>S.inbox.push({n:++S.seq.i,to,key:'h:'+S.seq.i,kind,t,s,a:a||null,id:id||null,at:m(ago),read:true,info:true});
NH('W1','ready','Lounge 2','B-44 ready · 2× Passion martini',3,'openBill','F-2042');
NH('W1','ok','Lounge 2','Round 2 approved · B-44 and K-20 to bar and kitchen',9,'openBill','F-2042');
NH('W1','ready','Lounge 2','K-19 ready · 1× Chicken wings',61,'openBill','F-2042');
NH('W1','ready','Lounge 2','B-40 ready · 2× Flamingo spritz, 2× St. George',64,'openBill','F-2042');
NH('W1','ok','Lounge 2','Round 1 approved · B-40 and K-19 to bar and kitchen',68,'openBill','F-2042');
NH('W1','call','Lounge 2','Attended · guests seated',75);
NH('W1','ok','Terrace 1','Bill paid · Cash, 50 ETB tip',120);
NH('W1','bad','Terrace 1','Round sent back · Walia out of the fridge, swapped for Habesha',160);
NH('C1','ok','Lounge 5','Bill paid · Telebirr TLB-9QZ004',30);
NH('C1','bad','Tab Marta and friends','You sent back the round · Item unavailable: Kitfo sliders',12);

/* when each seeded ticket became ready and was served, so the order board can age them */
const cap=x=>Math.min(x,t-MIN/2);S.bills.forEach(b=>b.rounds.forEach(r=>r.tix.forEach(k=>{if(k.st!='preparing'&&!k.readyAt)k.readyAt=cap(k.at+(k.stn=='bar'?4:7)*MIN);if(k.st=='served'&&!k.servedAt)k.servedAt=cap(k.readyAt+MIN)})));
const ST=(o,f)=>{const s=Object.assign({id:rid('S'),ph:'0911 555 '+String(100+S.stays.length*37).slice(-3),folio:[]},o);(f||[]).forEach(x=>s.folio.push(x));S.stays.push(s);return s};
const night=(type,d)=>({d,k:'night',desc:'Night, '+RT[type][0],amt:RT[type][1]});
ST({g:'Samuel Bekele',sur:'Bekele',type:'std',room:'101',in:-2,out:2,st:'in',idn:'EP4471209'},[night('std',-2),{d:-2,k:'pay',desc:'Payment, Cash',amt:560000},night('std',-1),night('std',0),{d:0,k:'charge',desc:'Lounge 3 bill',amt:258000}]);
ST({g:'Chidi Okafor',sur:'Okafor',type:'dlx',room:'201',in:-1,out:0,st:'in',idn:'A09912345'},[night('dlx',-1),{d:-1,k:'charge',desc:'Bar tab, Yonas',amt:96000}]);
ST({g:'Meseret Haile',sur:'Haile',type:'ste',room:'301',in:0,out:4,st:'in',idn:'EP5530981'},[night('ste',0),{d:0,k:'pay',desc:'Payment, Card (POS 440117)',amt:650000}]);
ST({g:'Hiwot Tsegaye',sur:'Tsegaye',type:'std',room:null,in:0,out:3,st:'booked'});
ST({g:'Kalkidan Abebe',sur:'Abebe',type:'dlx',room:'202',in:1,out:3,st:'booked'});
ST({g:'Anna Smith',sur:'Smith',type:'std',room:'102',in:2,out:5,st:'booked'});
ST({g:'Yohannes Tadesse',sur:'Tadesse',type:'std',room:'105',in:-1,out:1,st:'in',idn:'EP6620114'},[night('std',-1),night('std',0)]);
ST({g:'Grace Mwangi',sur:'Mwangi',type:'std',room:'107',in:-3,out:1,st:'in',idn:'AK7731902'},[night('std',-3),night('std',-2),night('std',-1),night('std',0),{d:-3,k:'pay',desc:'Payment, Card (POS 439801)',amt:1120000}]);
ST({g:'Ahmed Ali',sur:'Ali',type:'dlx',room:'204',in:0,out:2,st:'in',idn:'P01882231'},[night('dlx',0)]);
ST({g:'Lily Chen',sur:'Chen',type:'dlx',room:'206',in:-2,out:3,st:'in',idn:'E99120387'},[night('dlx',-2),night('dlx',-1),night('dlx',0),{d:-2,k:'pay',desc:'Payment, Card (POS 439655)',amt:760000}]);
ST({g:'Marco Rossi',sur:'Rossi',type:'ste',room:'303',in:-1,out:2,st:'in',idn:'YA5501876'},[night('ste',-1),night('ste',0),{d:-1,k:'charge',desc:'VIP 1 bill',amt:410000}]);
ST({g:'Liya Getachew',sur:'Getachew',type:'dlx',room:'208',in:0,out:2,st:'booked'});
ST({g:'Bethlehem Alemu',sur:'Alemu',type:'std',room:'106',in:1,out:4,st:'booked'});
ST({g:'Kofi Mensah',sur:'Mensah',type:'ste',room:'302',in:2,out:5,st:'booked'});
ST({g:'Abebe Girma',sur:'Girma',type:'std',room:'110',in:3,out:6,st:'booked'});
ST({g:'Daniel Wolde',sur:'Wolde',type:'std',room:'102',in:-3,out:0,st:'out'},[night('std',-3),night('std',-2),night('std',-1),{d:0,k:'pay',desc:'Payment, Telebirr (TLB-55A0K1)',amt:840000}]);
S.audit=[{at:m(200),by:'A1',a:'Price change',d:'Negroni 420 ETB to 450 ETB'},{at:m(150),by:'C1',a:'Discount',d:'Lounge 6: 10% off, regular guest',r:'Regular guest'},{at:m(12),by:'C1',a:'Round rejected',d:'Tab Marta and friends',r:'Item unavailable: Kitfo sliders'},{at:m(6),by:'K1',a:'Sold out',d:'Kitfo sliders marked sold out'}];
}
const me=()=>S.staff.find(x=>x.id==S.u);
const sname=id=>S.staff.find(x=>x.id==id)?.n||'Guest';
const first=id=>sname(id).split(' ')[0];
const M_=id=>S.menu.find(x=>x.id==id);
const tableOf=id=>S.tables.find(t=>t.id==id);
const billById=id=>S.bills.find(b=>b.id==id);
const openBill=tid=>S.bills.find(b=>b.open&&b.t==tid);
const label=b=>b.tab?'Tab '+b.tab:tableOf(b.t).n;
const rSt=r=>r.st!='approved'?r.st:r.tix.every(k=>k.st=='served')?'served':r.tix.some(k=>k.st=='ready')?'ready':'preparing';
/* rounds the bar and kitchen have not seen yet can be cancelled: not sent, waiting for the cashier, or sent back */
const CANX=new Set(['draft','pending','rejected']);
/* ---------- kanban ----------
   Every board (kitchen, bar, cashier, housekeeping, lounge) is drawn here: a column per state, a count, and a header that folds the column away.
   A card with data-drag moves between columns: drag it with a mouse, or press and hold on a touch screen.
   BOARD[id].can says whether a move is allowed (true, or the reason it is not); BOARD[id].move does it. The buttons on each card make the same moves. */
const BOARD={};
function kanban(id,cols){S.kbc=S.kbc||{};
return`<div class="kb" data-kb="${id}" data-k="kb:${id}" data-noexit>${cols.map(c=>{const z=!!S.kbc[id+':'+c.k],n=c.n??0;
return`<section class="kc kc-${c.cls||c.k}${z?' shut':''}" data-col="${c.k}" data-k="kc:${id}:${c.k}" data-noexit aria-label="${esc(c.t)}, ${n}"><header><button class="kc-t" data-a="kbFold" data-id="${id}:${c.k}" aria-expanded="${!z}" title="${z?'Show':'Fold'} ${esc(c.t)}"><h3>${c.t}<span class="kc-n num${c.hot&&n?' hot':''}" data-pulse>${n}</span></h3>${ic('fold','ic kc-f')}</button>${!z&&c.h?`<span class="kc-h">${c.h}</span>`:''}</header>${z?'':`<div class="kc-b">${c.body}</div>`}</section>`}).join('')}</div>`}
/* ticket states at the bar and in the kitchen. An approved ticket is preparing, and inside that queued, cooking (pouring) or on hold */
const kph=k=>k.st=='preparing'?(k.ph||'new'):k.st;
const PHL={kitchen:{soon:'Awaiting cashier',new:'Queued',cook:'Cooking',hold:'On hold',ready:'Ready at the pass',served:'Picked up'},bar:{soon:'Awaiting cashier',new:'Queued',cook:'Pouring',hold:'On hold',ready:'Ready for pickup',served:'Picked up'}};
const tixSt=k=>PHL[k.stn][kph(k)].toLowerCase();
const HOLDW=['Course timing','Waiting on an ingredient','Guest asked to wait','Remake'];
/* ---------- bar stock ----------
   A pour takes its measure from the open bottle, keg or jerrycan; when that runs dry the next sealed one is opened.
   A bottle served whole takes a sealed bottle. Draft pours also lose about 12% to foam and line cleaning. */
const STK=id=>S.stock.find(x=>x.id==id);
const stockMl=s=>s.full*s.size+s.open;
const pourMl=(s,ml)=>Math.round(ml*(1+s.loss));
const uses=x=>x.rx||(x.src?[[x.src,x.ml]]:[]);
const whole=(s,ml)=>s.pack||ml>=s.size,units=(s,ml)=>Math.max(1,Math.round(ml/s.size));
const leftOf=x=>{const u=uses(x);if(!u.length)return null;return Math.min(...u.map(([id,ml])=>{const s=STK(id);return whole(s,ml)?Math.floor(s.full/units(s,ml)):Math.floor(stockMl(s)/pourMl(s,ml))}))};
const yieldOf=s=>s.pack?Math.floor(s.full/units(s,s.std)):Math.floor(stockMl(s)/pourMl(s,s.std));
const lowS=s=>stockMl(s)<s.par*s.size;
const mlTxt=ml=>ml>=1000?+(ml/1000).toFixed(1)+' L':ml+' ml';
const pls=w=>/(ch|sh|s|x)$/.test(w)?w+'es':w+'s',cnt=(n,w)=>n+' '+(n==1?w:pls(w));
const amt=(n,s)=>s.bu=='g'?(n>=1000?+(n/1000).toFixed(1)+' kg':n+' g'):s.bu=='pc'?pl(n,'piece'):mlTxt(n);
const specOf=x=>x.rx?x.rx.map(([id,ml])=>STK(id).sh+' '+ml).join(' · '):x.ml&&!x.sv?'':x.ml?mlTxt(x.ml):'';
function draw(id,ml){const s=STK(id);if(whole(s,ml)){s.full=Math.max(0,s.full-units(s,ml));return}let need=pourMl(s,ml);
while(need>0){if(s.open<=0){if(!s.full)break;s.full--;s.open=s.size}const d=Math.min(need,s.open);s.open-=d;need-=d}}
/* the bartender pours a ticket: stock goes down by each measure, and a drink that can no longer be poured comes off the menu */
function pour(k){if(k.poured)return;k.poured=true;S.pours=S.pours||[];
k.items.forEach(i=>uses(M_(i.m)).forEach(([id,ml])=>{for(let n=0;n<i.q;n++)draw(id,ml);S.pours.push({at:now(),sid:id,ml:pourMl(STK(id),ml)*i.q,k:k.id,by:S.u})}));
S.menu.forEach(x=>{if(x.ok&&leftOf(x)===0){x.ok=false;x.out86=true;audit('Sold out',x.n+' ran out at the '+(x.stn=='bar'?'bar':'kitchen'))}})}
const tixTxt=k=>k.items.map(i=>i.q+'× '+M_(i.m).n).join(', ');
const ORDST=['draft','pending','rejected','preparing','ready','served'];
const STL={draft:'Not sent',pending:'Awaiting cashier',rejected:'Sent back',preparing:'Preparing',ready:'Ready',served:'Served'};
const lev=(a,b)=>{let p=[...Array(b.length+1).keys()];for(let i=1;i<=a.length;i++){const c=[i];for(let j=1;j<=b.length;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]==b[j-1]?0:1));p=c}return p[b.length]};
/* every typed word must hit: as a substring, as letters in order inside one word ("tbs" finds tibs), or within a typo of a word ("negorni") */
const fuzzy=(q,text)=>{const t=norm(text),ws=t.split(/[^a-z0-9]+/).filter(Boolean);
return norm(q).split(/\s+/).filter(Boolean).every(k=>t.includes(k)||k.length>=3&&ws.some(w=>{let i=0;for(const ch of w)if(ch==k[i])i++;return i==k.length})||k.length>=4&&ws.some(w=>Math.min(lev(k,w),lev(k,w.slice(0,k.length)))<=(k.length>=7?2:1)))};
const BADGE={draft:['b-n','Draft'],pending:['b-wait','Awaiting cashier'],rejected:['b-bad','Rejected'],preparing:['b-prep','Preparing'],ready:['b-ready','Ready'],served:['b-n','Served'],booked:['b-ready','Booked'],seated:['b-pink','Seated'],noshow:['b-bad','No-show'],cancelled:['b-n','Cancelled'],completed:['b-n','Completed']};
const bd=s=>`<span class="badge ${BADGE[s][0]}">${BADGE[s][1]}</span>`;
const itemsSum=items=>sum(items,i=>M_(i.m).p*i.q);
const allServed=b=>b.rounds.length>0&&b.rounds.every(r=>rSt(r)=='served');
function money(b){
const units=[];b.rounds.filter(r=>r.st=='approved').forEach(r=>r.items.forEach(i=>{for(let k=0;k<i.q;k++)units.push({key:r.id+':'+i.m+':'+k,m:i.m,p:M_(i.m).p})}));
const ok=b.disc.filter(d=>d.st=='ok'),comp=new Set(ok.filter(d=>d.kind=='comp').map(d=>d.key));
units.forEach(u=>u.net=comp.has(u.key)?0:u.p);
const gross=sum(units,u=>u.p),base=sum(units,u=>u.net),compAmt=gross-base;
const disc=Math.min(base,sum(ok.filter(d=>d.kind!='comp'),d=>d.kind=='pct'?Math.round(base*d.val/100):d.val)),total=base-disc;
const sp=b.split;let parts;
if(sp.mode=='even'){const n=sp.n,e=Math.floor(total/n);parts=Array.from({length:n},(_,i)=>i?e:total-e*(n-1))}
else if(sp.mode=='item'){const n=sp.n,g=Array(n).fill(0);units.forEach(u=>g[sp.as[u.key]||0]+=u.net);parts=g.map(x=>base?x-Math.round(disc*x/base):0);parts[0]+=total-sum(parts,x=>x)}
else parts=[total];
const pays=S.payments.filter(p=>p.bill==b.id),paid=sum(pays,p=>p.amt);
const partPaid=parts.map((x,i)=>x<=0||pays.some(p=>p.part==i));
return{units,gross,compAmt,disc,total,paid,due:total-paid,parts,partPaid,pays};
}
function tStatus(t){
const b=openBill(t.id),call=S.calls.find(c=>c.t==t.id),res=S.res.find(r=>r.t==t.id&&r.st=='booked'&&r.at-now()<3*60*MIN);
if(call)return['call','Guest calling',b];
if(!b)return res?['res','Reserved '+hm(res.at),b]:['free','Free',b];
const st=b.rounds.map(rSt);
if(st.includes('ready'))return['ready','Ready to serve',b];
if(st.includes('rejected'))return['bad','Round rejected',b];
if(st.includes('pending'))return['wait','Awaiting cashier',b];
if(st.includes('preparing'))return['prep','Preparing',b];
if(st.includes('draft'))return['seat','Ordering',b];
if(allServed(b))return['check','Eating · '+ETB(money(b).due),b];
return['seat','Seated',b];
}
function note(to,k,msg,bill){S.notes.unshift({id:S.seq.n++,to,k,msg,bill})}
function audit(a,d,r){S.audit.unshift({at:now(),by:S.u,a,d,r})}
/* ---------- render engine: keyed DOM morph, so motion can follow state ----------
   data-k: stable key. Kept nodes slide to their new place (FLIP), new nodes rise in, removed nodes fade out where they were.
   data-fx: view | fade | pop | css (css = the element animates itself). data-noexit: no fade-out. data-nofx on a container: no motion inside.
   data-pulse: bump when its text changes. Inputs keep what the person is typing. */
const{RM,rects,fx,pills,pulse,flash,toastIn,toastOut,shake}=window.Motion;
const kOf=n=>n.nodeType==1?n.getAttribute('data-k'):null;
function morph(a,b){
if(a.nodeType!=1){if(a.nodeValue!==b.nodeValue)a.nodeValue=b.nodeValue;return}
if(a.nodeName!=b.nodeName||kOf(a)!=kOf(b)){a.replaceWith(b);return}
const pill=a.classList.contains('pill'),bump=a.hasAttribute('data-pulse')&&a.textContent!=b.textContent,tg=a.tagName;
for(const{name}of[...a.attributes])if(!b.hasAttribute(name)&&!(pill&&name=='style'))a.removeAttribute(name);
for(const{name,value}of b.attributes)if(a.getAttribute(name)!==value)a.setAttribute(name,value);
if(tg=='INPUT'||tg=='TEXTAREA'){const v=b.getAttribute('value')??'';if(a.value!==v&&(a!==document.activeElement||S.f[a.id]!==a.value))a.value=v;return}
let sv;if(tg=='SELECT'){const o=[...b.querySelectorAll('option')].find(o=>o.hasAttribute('selected'));if(o)sv=o.getAttribute('value')??o.textContent}
kids(a,b);
if(sv!=null&&a.value!=sv)a.value=sv;
if(bump)pulse(a);
}
function kids(p,np){
const by=new Map();for(let c=p.firstChild;c;c=c.nextSibling){const k=kOf(c);if(k)by.set(k,c)}
let ref=p.firstChild;
for(const n of[...np.childNodes]){const k=kOf(n);let m=null;
if(k){m=by.get(k);if(m)by.delete(k)}else{let c=ref;while(c&&kOf(c))c=c.nextSibling;if(c&&c.nodeName==n.nodeName)m=c}
if(m){if(m===ref)ref=ref.nextSibling;else p.insertBefore(m,ref);morph(m,n)}else p.insertBefore(n,ref)}
while(ref){const x=ref.nextSibling;ref.remove();ref=x}
}
/* phone order board: keep the chosen stage tab in view inside its scrolling strip */
function keepSeg(){const ks=$('.kseg .seg'),on=ks?.querySelector(':scope>.on');if(!on)return;const d=on.offsetLeft-ks.scrollLeft;if(d<0||d+on.offsetWidth>ks.clientWidth)ks.scrollLeft=on.offsetLeft-(ks.clientWidth-on.offsetWidth)/2}
function stackLabels(){for(const c of document.querySelectorAll('.stack td:not([data-l])')){let i=0,p=c;while(p=p.previousElementSibling)i+=p.colSpan;c.dataset.l=c.closest('table').rows[0].cells[i]?.textContent||''}}
function hlFlash(){if(!S.hl)return;const el=document.querySelector(`[data-k="${CSS.escape(S.hl)}"]`);S.hl=null;if(!el)return;
flash(el)}
/* ---------- feedback: toasts with undo, inline field errors ---------- */
let LAST=null,UNDO=null;
function toast(t,o={}){let box=$('.toasts');if(!box){box=document.createElement('div');box.className='toasts';document.body.append(box)}
const k=o.k||'ok',d=document.createElement('div');d.className='toast t-'+k;d.setAttribute('role',k=='bad'?'alert':'status');
d.innerHTML=`<span class="ti">${ic(o.i||(k=='bad'?'x':k=='info'?'info':'check'))}</span><span class="sp">${esc(t)}</span>${o.undo?`<button type="button">${ic('undo')}Undo</button>`:o.act?`<button type="button">${esc(o.act[0])}</button>`:''}`;
if(o.undo){box.querySelectorAll('.toast button').forEach(b=>b.remove());const snap=UNDO;d.querySelector('button').onclick=()=>{if(UNDO===snap){UNDO=null;restore(snap)}kill(d)}}
if(o.act&&!o.undo)d.querySelector('button').onclick=()=>{o.act[1]();kill(d)};
box.prepend(d);while(box.children.length>3)box.lastElementChild.remove();
toastIn(d);
let tm=setTimeout(()=>kill(d),o.undo?6000:k=='call'?9000:k=='bad'?4500:2800);d.onpointerenter=()=>clearTimeout(tm);d.onpointerleave=()=>{tm=setTimeout(()=>kill(d),2000)}}
function kill(d){if(!d.isConnected||d.dataset.out)return;d.dataset.out=1;toastOut(d).then(()=>d.remove())}
function err(msg,fid){if(fid&&document.getElementById(fid)){S.err={id:fid,msg};render();document.getElementById(fid)?.focus();return}
toast(msg,{k:'bad'});const b=LAST;if(b&&b.isConnected)shake(b)}
const snap=()=>{UNDO=structuredClone(S)};
function restore(o){const cur=S.bill,keep={u:S.u,v:S.v,pop:false,ibx:false,pal:false,modal:null,pay:null,f:{},theme:S.theme,err:null,inbox:S.inbox,seen:S.seen};S=Object.assign(o,keep);S.bill=cur&&billById(cur)?.open?cur:null;if(S.v=='order'&&!S.bill&&!S.tbl)S.v=NAV[me().r][0][0];render();toast('Undone',{k:'info',i:'undo'})}
const F=(id,v='')=>S.f[id]??v;
const inp=(id,lab,ph='',extra='')=>{const e=S.err?.id==id;return`<label>${lab}<input id="${id}" value="${esc(F(id))}" placeholder="${esc(ph)}" ${extra}${e?` aria-invalid="true" aria-describedby="e-${id}"`:''}>${e?`<div class="ferr" id="e-${id}">${esc(S.err.msg)}</div>`:''}</label>`};
/* ---------- views ---------- */
/* "Needs you": live state, not messages, so it clears itself when the work is done */
function attn(){const u=me(),L=[];if(!u)return L;
S.calls.forEach(c=>{if(u.r=='waiter'&&S.asg[c.t]==u.id)L.push({k:'call',t:tableOf(c.t).n,s:'Calling · '+dur(c.at),at:c.at,a:'attend',id:c.t,sec:tableOf(c.t).s})});
const W=u.r=='waiter';
/* the waiter hears when their drinks or dishes are ready to pick up */
if(W)S.bills.filter(b=>b.open&&b.owner==u.id).forEach(b=>b.rounds.forEach(r=>r.tix.forEach(k=>{if(k.ph=='hold'&&k.st=='preparing'&&k.hold!='On hold')L.push({k:'hold',key:'hold:'+k.id+'@'+k.heldAt,t:label(b),s:k.id+' on hold · '+k.hold,a:'tixOpen',id:k.id});if(k.st=='ready')L.push({k:'pick',key:'pick:'+k.id,t:label(b),s:k.id+' ready at the '+(k.stn=='bar'?'bar':'kitchen pass')+' · '+tixTxt(k),a:'tixOpen',id:k.id})})));
/* the bartender hears every new ticket, every chase from a waiter, and stock running low */
const ST=stnOfRole(u.r);
if(ST){S.bills.filter(b=>b.open).forEach(b=>b.rounds.forEach(r=>r.tix.forEach(k=>{if(k.stn!=ST||k.st!='preparing')return;
if(k.rush)L.push({k:'rush',key:'rush:'+k.id+'@'+k.rush,t:label(b),s:first(b.owner)+' wants '+k.id+' now · '+tixTxt(k),a:'goTix',id:k.id,at:k.rush});
else if(b.owner!=u.id)L.push({k:'tix',key:'tix:'+k.id,t:label(b),s:'New ticket '+k.id+' · '+tixTxt(k),a:'goTix',id:k.id})})));
S.stock.filter(s=>s.stn==ST&&lowS(s)).forEach(s=>L.push({k:'low',key:'low:'+s.id,t:s.n,s:'Low stock · '+(s.pack?cnt(s.full,s.unit):'about '+yieldOf(s)+' '+s.stdL+'s')+' left, par '+(s.pack?cnt(s.par,s.unit):s.par+' sealed'),a:'goStock',id:s.id}))}
S.bills.filter(b=>b.open&&b.owner==u.id).forEach(b=>{const st=b.rounds.map(rSt),sec=b.t?tableOf(b.t).s:null;
if(!W&&st.includes('ready'))L.push({k:'ready',t:label(b),s:b.rounds.flatMap(r=>r.tix).filter(k=>k.st=='ready').map(k=>k.id).join(' and ')+' ready to serve',a:'openBill',id:b.id,sec});
if(st.includes('rejected'))L.push({k:'bad',key:'bad:'+b.rounds.filter(r=>r.st=='rejected').map(r=>r.id).join(','),t:label(b),s:'Round sent back · '+b.rounds.find(r=>r.st=='rejected').why,a:'openBill',id:b.id,sec});
if(!W&&b.disc.some(d=>d.st=='wait'))L.push({k:'wait',t:label(b),s:'Discount waiting for admin',a:'openBill',id:b.id,sec})});
if(u.r=='cashier')S.bills.filter(b=>b.open).forEach(b=>b.rounds.forEach((r,i)=>{if(r.st=='pending')L.push({k:'wait',key:'pend:'+r.id,t:label(b),s:'Round '+(i+1)+' to approve · '+first(b.owner)+' · '+ETB(itemsSum(r.items)),a:'goRound',id:r.id})}));
S.notes.filter(n=>n.to==u.id).forEach(n=>L.push({k:'bad',t:n.t||'Notice',s:n.msg,a:'noteOpen',id:n.id}));
return L}
function attnV(){const L=attn();if(!L.length)return'';return`<div class="attn" role="region" aria-label="Needs you">${L.map(x=>`<button class="att k-${x.k}" data-k="at:${x.k}:${x.id}" data-a="${x.a}" data-id="${x.id}"><i></i><span><b>${esc(x.t)}</b><span>${esc(x.s)}</span></span></button>`).join('')}</div>`}
/* ---------- view heroes (focus shell) ----------
   Greeting and shift line, a live headline, counts that pulse when they change, and one big primary action.
   The primary action is the next thing to do (serve, approve, pour, check in) whenever there is one. */
const hi=()=>{const h=new Date().getHours();return(h>=5&&h<12?'Good morning':h>=12&&h<17?'Good afternoon':'Good evening')+', <b>'+esc(first(S.u))+'</b>'};
const pl=(n,one,many)=>n+' '+(n==1?one:many||one+'s');
function heroV(k,o){return`<section class="hero" data-k="hero:${k}" data-noexit aria-label="${esc(TITLE[k]||k)} summary"><div class="hero-l"><h1>${o.h}</h1>${o.sub?`<span class="hero-sub">${o.sub}</span>`:''}</div>${o.act?`<div class="hero-r">${o.act}</div>`:''}</section>`}
const cta=(a,id,icon,t,sub,cls='pri',dis,short)=>short&&cls==''?'':`<button type="button" class="btn cta ${cls}" data-a="${a}"${id!=null?` data-id="${esc(id)}"`:''} data-k="cta:${a}:${esc(id??'')}"${dis?' disabled':''}${short?` aria-label="${t}"`:''}>${ic(icon)}<span class="cta-t"><b>${t}</b>${sub?`<small>${sub}</small>`:''}</span>${short?`<span class="cta-s" aria-hidden="true">${short}</span>`:''}</button>`;
function orderV(){
const b=S.bill?billById(S.bill):null,u=me(),W=u.r=='waiter',BT=u.r=='bartender',home=S.v=='take',t=tableOf(S.tbl)||{n:''};
/* the bartender sees only the bar, sorted by how a drink is poured; everyone else sees the full menu */
const pool=BT?S.menu.filter(x=>x.stn=='bar'):S.menu,cOf=x=>BT?x.sc:x.c;
const cats=BT?SCO.filter(c=>pool.some(x=>x.sc==c)):[...new Set(S.menu.map(x=>x.c))],cat=cats.includes(S.cat)?S.cat:null,draft=b?.rounds.find(r=>r.st=='draft'),q=F('mq').trim(),nq=norm(q);
/* one tile per drink: its serves (single, double, bottle) open in a picker */
const G=l=>{const seen=new Set;return l.filter(x=>!x.g||!seen.has(x.g)&&seen.add(x.g))},vars=x=>x.g?pool.filter(y=>y.g==x.g):[x];
const inDraft=id=>draft?.items.find(i=>i.m==id)?.q||0,inG=x=>sum(vars(x),y=>inDraft(y.id)),catDraft=c=>sum(draft?.items.filter(i=>cOf(M_(i.m))==c)||[],i=>i.q);
const list=G(q?pool.filter(x=>nq.split(/\s+/).every(t=>norm(x.n+' '+x.c+' '+(x.sc||'')+' '+x.d).includes(t))).sort((a,c)=>c.ok-a.ok):cat?pool.filter(x=>cOf(x)==cat):[]);
const tile=(x,i)=>{const V=vars(x),ok=V.some(y=>y.ok),nm=x.g||x.n,n=inG(x),lo=ok?Math.max(...V.map(y=>leftOf(y)??99)):99,min=Math.min(...V.map(y=>y.p));
const sub=x.g?V.map(y=>y.sv).join(' · '):x.tag||'';
return`<button class="it ${ok?'':'out'}" data-k="m:${x.g?'g:'+esc(x.g):x.id}" data-a="${x.g?'serveP':'add'}" data-id="${x.g?esc(x.g):x.id}" ${ok?'':'aria-disabled="true"'} aria-label="${esc(nm)}, ${ok?(x.g?'from ':'')+ETB(min):'sold out'}${n?', '+n+' in this round':''}">${pic(x,'it-pic')}<span class="it-b"><span><b>${q?hlt(nm,q):esc(nm)}</b>${sub?`<br><span class="tag">${esc(sub)}</span>`:''}</span><span class="p"><span class="num">${ok?(x.g?'from ':'')+ETB(min):'Sold out'}</span>${lo<=5?`<span class="left">${lo} left</span>`:ic(x.stn=='bar'?'glass':'pot','ic stn')}</span></span>${n?`<span class="q" data-k="q:${x.g?'g:'+esc(x.g):x.id}" data-fx="pop" data-pulse>${n}</span>`:''}</button>`};
/* dish lists come in pages: 6 on a phone (2 × 3), 8 on wider screens */
const per=PHONE.matches?6:8,pages=Math.max(1,Math.ceil(list.length/per)),pg=Math.min(S.pg||0,pages-1),shown=list.slice(pg*per,pg*per+per);
const pager=pages>1?`<nav class="pager" aria-label="Pages" data-k="pager"><button class="btn sm" data-a="pg" data-id="${pg-1}" ${pg?'':'disabled'} aria-label="Previous page">‹</button>${Array.from({length:pages},(_,i)=>`<button class="btn sm${i==pg?' pri':''}" data-a="pg" data-id="${i}"${i==pg?' aria-current="page"':''} aria-label="Page ${i+1}">${i+1}</button>`).join('')}<button class="btn sm" data-a="pg" data-id="${pg+1}" ${pg<pages-1?'':'disabled'} aria-label="Next page">›</button><span class="mute sm">${pg*per+1}–${pg*per+shown.length} of ${list.length}</span></nav>`:'';
const card=c=>{const n=G(pool.filter(x=>cOf(x)==c)).length,d=catDraft(c);
return`<button class="cc" data-k="cc:${esc(c)}" data-a="cat" data-id="${esc(c)}" aria-label="${esc(c)}, ${pl(n,'item')}${d?', '+d+' in this round':''}">${pic({n:CATPIC[c],c},'cc-pic')}<span class="cc-b"><b>${esc(c)}</b><small>${pl(n,'item')}</small></span>${d?`<span class="q" data-k="cd:${esc(c)}" data-fx="pop" data-pulse>${d}</span>`:''}</button>`};
const browse=q?`<div class="items" data-k="items:q:${pg}" data-noexit data-nofx>${shown.map(tile).join('')||`<div class="empty">Nothing on the menu matches “${esc(q)}”. <button class="btn sm" data-a="clearMq">Clear search</button></div>`}</div>${pager}`
:cat?`<div class="cath" data-k="cath:${esc(cat)}"><button class="btn" data-a="cats" aria-label="Back to all categories">←</button><h3 class="sp">${ic(CATIC[cat])}${esc(cat)}</h3><span class="mute sm">${pl(list.length,'item')}</span></div><div class="items" data-k="items:${esc(cat)}:${pg}" data-noexit data-fx="view">${shown.map(tile).join('')}</div>${pager}`
:`<div class="cgrid" data-k="cgrid" data-noexit data-fx="view">${cats.map(card).join('')}</div>`;
const can=!b||b.owner==u.id;
/* round cards are all the same height: three lines, then "+N more · See all" opens the whole round in a sheet */
const RL=3,keyOf=r=>r.st=='draft'?'draft':rSt(r),rq=F('rq').trim();
const rnd=(r,i)=>{const st=rSt(r),dr=r.st=='draft',tl=dr?(W?'Not sent yet':'New round'):(W?'Sent ':'Round ')+(i+1),more=r.items.length-RL,n=sum(r.items,x=>x.q);
const x=can&&CANX.has(r.st)?`<button class="rx" data-a="cancelRound" data-id="${r.id}" aria-label="Cancel ${dr?'this order':'this round'}" title="${dr?'Clear this order':'Cancel this round'}">${ic('x')}</button>`:'';
const foot=dr?(can?`<div class="rnd-f"><button class="btn" data-a="review">Review</button><button class="btn pri sp" data-a="send">${W?'Send':'Send to cashier'} · <span class="num" data-pulse>${ETB(itemsSum(r.items))}</span></button></div>`:'')
:r.st=='rejected'?`<div class="rnd-f"><span class="rnd-why" title="${esc(r.why)}">${esc(r.why)}</span>${can?`<button class="btn sm" data-a="editRound" data-id="${r.id}">Edit and resend</button>`:''}</div>`
:`<div class="rnd-f"><span class="rnd-tix">${r.st=='pending'?`<span class="mute sm">Sent ${hm(r.sent||r.at)}</span>`:r.tix.map(k=>`<span class="badge ${k.st=='ready'?'b-ready':k.st=='served'?'b-n':k.ph=='hold'?'b-wait':'b-prep'}">${k.id} ${tixSt(k)}</span>`).join('')}</span><b class="num">${ETB(itemsSum(r.items))}</b></div>`;
return`<article class="rnd${dr?' draft':''}" data-k="r:${r.id}"><div class="ln rnd-h"><b>${tl}</b><span class="rh">${W&&dr?'':`<span data-k="rs:${r.id}:${st}" data-fx="pop">${bd(st)}</span>`}${x}</span></div>
<button class="rnd-b" data-a="${dr?'review':'rndOpen'}" data-id="${r.id}" aria-label="See all ${pl(n,'item')} in ${tl}">${r.items.slice(0,RL).map(it=>{const m=M_(it.m);return`<span class="ln"><span class="li">${pic(m,'th')}<span class="nm">${it.q}× ${hlt(m.n,rq)}</span></span><span class="num mute">${ETB(m.p*it.q)}</span></span>`}).join('')}<span class="rnd-more">${more>0?`+${more} more · `:''}See all</span></button>${foot}</article>`};
/* find a round by the dishes in it (forgiving: letters in order, or a typo or two) and filter by where it is */
const RS=b?b.rounds.map((r,i)=>[r,i]):[],present=[...new Set(RS.map(([r])=>keyOf(r)))],rf=present.includes(S.rf)?S.rf:'all';
const vis=RS.filter(([r])=>(rf=='all'||keyOf(r)==rf)&&(!rq||fuzzy(rq,r.items.map(x=>M_(x.m).n+' '+M_(x.m).c).join(' '))));
const tools=RS.length>1?`<div class="rtools">${srch('rq','Search orders by dish','aria-label="Search orders by dish"')}${chips([['all','All',RS.length],...ORDST.filter(k=>present.includes(k)).map(k=>[k,STL[k],RS.filter(([r])=>keyOf(r)==k).length])],rf,'rf')}</div>`:'';
const last=b&&[...b.rounds].reverse().find(r=>r.st=='approved');
let foot='';
if(b&&!W&&!BT){const mo=money(b),wait=b.disc.some(d=>d.st=='wait'),ready=allServed(b)&&!wait;
foot=`${can&&last&&!b.rounds.some(r=>r.st=='pending')?`<button class="btn again" data-a="again" data-id="${last.id}">${ic('repeat')}Same again · ${ETB(itemsSum(last.items))}</button>`:''}<div class="tot"><div class="ln"><span class="mute">Items</span><span class="num">${ETB(mo.gross)}</span></div>${mo.compAmt+mo.disc?`<div class="ln"><span class="mute">Discounts</span><span class="num">−${ETB(mo.compAmt+mo.disc)}</span></div>`:''}${mo.paid?`<div class="ln"><span class="mute">Paid</span><span class="num">−${ETB(mo.paid)}</span></div>`:''}<div class="ln"><span>Due</span><span class="big num" data-pulse>${ETB(mo.due)}</span></div>
${wait?'<span class="badge b-wait">Discount waiting for admin approval</span>':''}
${can?`<div class="row"><button class="btn" data-a="discount" ${mo.total?'':'disabled'}>Discount</button><button class="btn pri sp" data-a="pay" ${ready?'':'disabled'}>Take payment</button></div>${ready?'':`<span class="mute sm">${wait?'Payment unlocks once admin decides on the discount.':'Payment unlocks once every round is served.'}</span>`}`:''}</div>`}
const dn=draft?sum(draft.items,i=>i.q):0;
/* the waiter's screen has no header: calls arrive as toasts and in the notification center */
const head=home?''
:`<div class="row" style="margin-bottom:14px"><button class="btn" data-a="back" aria-label="Back">←</button><div class="sp"><h2>${esc(b?label(b):t.n)}</h2><span class="mute sm">${b?`${b.id} · opened ${hm(b.opened)} by ${esc(sname(b.owner))}`:'New bill opens with the first item'}</span></div></div>`;
return`${head}${BT&&home?barTop(b):''}
<div class="order" data-p="${S.pane}"><div class="mcol">${srch('mq','Search to add a dish or drink','enterkeyhint="done" aria-label="Search the menu. Enter adds the top match"')}${browse}</div>
<aside class="check card" aria-label="${W||BT?'Order':'Bill'}">${b?`${tools}<div class="rnds" data-k="rnds:${rf}" data-noexit>${vis.map(([r,i])=>rnd(r,i)).join('')||`<div class="empty">No orders match${rq?` “${esc(rq)}”`:''}. <button class="btn sm" data-a="rqClear">Show all</button></div>`}</div>`:`<p class="mute">${W?'Tap dishes to add them to the order.':BT?'Tap drinks to start an order. The cashier approves it and takes payment.':'Tap items to start this bill. Drinks go to the bar, food to the kitchen, after the cashier approves.'}</p>`}${foot}</aside></div>
${draft&&can&&S.pane=='menu'?`<div class="obar" data-k="obar" data-fx="css"><button class="rx" data-a="cancelRound" data-id="${draft.id}" aria-label="Clear the items not sent yet" title="Clear">${ic('x')}</button><span class="sp"><b><span data-pulse>${dn}</span> new item${dn>1?'s':''}</b><br><span class="sm" style="opacity:.75">${ETB(itemsSum(draft.items))} · not sent</span></span><button class="btn" data-a="review">Review</button><button class="btn pri" data-a="send">Send</button></div>`:''}
<nav class="pbar" aria-label="Menu or ${W||BT?'order':'bill'}">${seg([['menu',ic('list')+'<span>Menu</span>'],W||BT?['check',ic('ticket')+'<span>Order</span>',dn?String(dn):'']:['check',ic('ticket')+'<span>Bill</span>',b?ETB(money(b).due+(draft?itemsSum(draft.items):0)):'']],S.pane,'pane','panes')}</nav>`}
function tabsV(){const u=me(),ts=S.bills.filter(b=>b.open&&b.tab),mt=ts.filter(b=>b.owner==u.id),rs=mt.flatMap(b=>b.rounds),e=S.err?.id=='tabname';
const form=`<form class="newtab" data-f="newTab"><div class="fld"><input id="tabname" value="${esc(F('tabname'))}" placeholder="Guest name for a new tab" aria-label="Guest name for a new tab" autocomplete="off" enterkeyhint="go"${e?' aria-invalid="true" aria-describedby="e-tabname"':''}>${e?`<div class="ferr" id="e-tabname">${esc(S.err.msg)}</div>`:''}</div><button class="btn pri cta">${ic('plus')}<span class="cta-t"><b>Open tab</b><small>Then add the first round</small></span></button></form>`;
return heroV('tabs',{sub:pl(ts.length,'tab')+' open across the venue',h:mt.length?`${pl(mt.length,'open tab')} on you`:'No open tabs on you',
stats:[['ready',rs.filter(r=>rSt(r)=='ready').length,'ready to serve'],['wait',rs.filter(r=>r.st=='pending').length,'with the cashier'],['bad',rs.filter(r=>r.st=='rejected').length,'sent back'],['',ETB(sum(mt,b=>money(b).due)),'due on your tabs']],act:form})+attnV()+`
<div class="cols">${ts.map(b=>{const st=b.rounds.map(rSt),k=st.includes('ready')?'ready':st.includes('rejected')?'rejected':st.includes('pending')?'pending':st.includes('preparing')?'preparing':st.length?'served':'draft',mine=b.owner==u.id;
return`<button class="card" data-k="tab:${b.id}" style="text-align:left;cursor:${mine?'pointer':'not-allowed'};opacity:${mine?1:.6}" data-a="${mine?'openBill':'nop'}" data-id="${b.id}"><div class="ln"><h3>${esc(b.tab)}</h3>${bd(k)}</div><div class="ln mute sm" style="margin-top:8px"><span>${esc(sname(b.owner))} · open ${dur(b.opened)}</span><b class="num" style="color:var(--ink)">${ETB(money(b).due)}</b></div></button>`}).join('')||'<div class="empty">No open tabs.</div>'}</div>`}
function stationV(stn){const u=me(),L=PHL[stn],all=[],soon=[];
S.bills.filter(b=>b.open).forEach(b=>b.rounds.forEach((r,ri)=>{if(r.st=='pending'){const its=r.items.filter(i=>M_(i.m).stn==stn);if(its.length)soon.push([b,r,its])}r.tix.forEach(k=>{if(k.stn==stn)all.push([b,k])})}));
const day=now()-120*MIN,by=p=>all.filter(([,k])=>kph(k)==p);
const C={new:by('new').sort((a,c)=>(c[1].rush?1:0)-(a[1].rush?1:0)||a[1].at-c[1].at),cook:by('cook').sort((a,c)=>(c[1].rush?1:0)-(a[1].rush?1:0)||(a[1].fired||a[1].at)-(c[1].fired||c[1].at)),hold:by('hold'),ready:by('ready'),served:by('served').filter(([,k])=>(k.servedAt||k.at)>day).sort((a,c)=>(c[1].servedAt||0)-(a[1].servedAt||0))};
const items=k=>`<ul>${k.items.map(i=>{const m=M_(i.m),sp=stn=='bar'?specOf(m):'';return`<li><b>${i.q}</b>${esc(m.n)}${sp?` <small class="mute">${esc(sp)}</small>`:''}</li>`}).join('')}</ul>`;
const card=([b,k])=>{const ph=kph(k),since=ph=='cook'?k.fired||k.at:ph=='hold'?k.heldAt||k.at:ph=='ready'?k.readyAt||k.at:ph=='served'?k.servedAt||k.at:k.at,a=mins(since),cls=ph=='new'||ph=='cook'?(a>=15?'a2':a>=8?'a1':''):'',own=b.owner==u.id;
const mv=(to,t,c='')=>`<button class="btn ${c}" data-a="kmove" data-id="${k.id}|${to}">${t}</button>`;
const foot=ph=='new'?mv('cook',stn=='bar'?'Start':'Start cooking')+mv('ready',ic('check')+'Ready','ok')
:ph=='cook'?mv('hold','Hold','ghost')+mv('ready',ic('check')+(stn=='bar'?'Poured':'Ready'),'ok')
:ph=='hold'?(k.hold=='On hold'?`<span class="chipset">${HOLDW.map(w=>`<button class="chip" data-a="holdWhy" data-id="${k.id}|${w}">${w}</button>`).join('')}</span>`:'')+mv('cook','Resume','pri')
:ph=='ready'?(own?mv('served','Serve at counter','pri'):`<span class="badge b-ready">Waiting for ${esc(first(b.owner))}</span>`+mv('served','Picked up','ghost sm'))
:`<span class="mute sm">Picked up ${hm(k.servedAt||k.at)}${k.remake?' · remade':''}</span>`;
return`<article class="tk ${cls}${k.rush&&k.st=='preparing'?' rush':''}" data-k="k:${k.id}" data-drag="${k.id}"><header><b>${k.id}</b><span class="age num">${ph=='served'?'':a+' min'}</span></header><div class="mute sm tk-w">${esc(label(b))} · ${esc(first(b.owner))}</div>
${k.rush&&k.st=='preparing'?`<div class="pq-w">${ic('calls')}${esc(first(b.owner))} wants it now</div>`:''}${ph=='hold'&&k.hold&&k.hold!='On hold'?`<div class="tk-hold">${ic('info')}${esc(k.hold)}</div>`:''}${k.remake&&k.st!='served'?'<div class="tk-hold">Remake</div>':''}
${items(k)}<footer>${foot}</footer></article>`};
const soonCard=([b,r,its])=>`<article class="tk soon" data-k="ks:${r.id}"><header><b>${esc(label(b))}</b><span class="age num">${mins(r.sent||r.at)} min</span></header><div class="mute sm tk-w">${esc(first(b.owner))} · with the cashier</div><ul>${its.map(i=>`<li><b>${i.q}</b>${esc(M_(i.m).n)}</li>`).join('')}</ul></article>`;
const E={soon:'Rounds the cashier has not approved yet show here, so you can see what is coming.',new:'Approved tickets land here.',cook:stn=='bar'?'Drag a ticket here when you start pouring.':'Drag a ticket here when it goes on the stove.',hold:'Tickets waiting on course timing, an ingredient or the guest.',ready:'Nothing waiting for pickup.',served:'Picked up tickets from the last two hours.'};
const col=(k,body,n,o={})=>({k,t:L[k],n,body:body||`<p class="kc-e">${E[k]}</p>`,...o});
const ad={};[...C.new,...C.cook,...C.hold].forEach(([,k])=>k.items.forEach(i=>ad[i.m]=(ad[i.m]||0)+i.q));
const o=C.new[0]||null,c0=C.cook[0]||null,age=o?mins(o[1].at):0;
const hero=heroV(stn,{sub:stn=='bar'?'Bar':'Kitchen',h:C.new.length+C.cook.length?`${pl(C.new.length+C.cook.length,'ticket')} to ${stn=='bar'?'pour':'cook'}`:stn=='bar'?'The rail is clear':'The pass is clear',
stats:[['wait',C.new.length,'queued'],['prep',C.cook.length,L.cook.toLowerCase()],['bad',C.hold.length,'on hold'],['ready',C.ready.length,'waiting for pickup'],[age>=15?'bad':age>=8?'wait':'',o?age+' min':'—','oldest queued']],
act:o?cta('kmove',o[1].id+'|cook','next',`Start ${o[1].id}`,esc(label(o[0])+' · '+tixTxt(o[1]))):c0?cta('kmove',c0[1].id+'|ready','check',`Mark ${c0[1].id} ready`,esc(label(c0[0])+' · '+tixTxt(c0[1])),'ok'):''});
const out=S.menu.filter(x=>x.stn==stn);
return hero+`${Object.keys(ad).length?`<div class="allday" aria-label="All day"><b>All day</b>${Object.entries(ad).map(([m,q])=>`<span class="ad" data-k="ad:${m}"><b class="num" data-pulse>${q}</b> ${esc(M_(+m).n)}</span>`).join('')}</div>`:''}
${kanban(stn,[col('soon',soon.map(soonCard).join(''),soon.length,{cls:'soon'}),col('new',C.new.map(card).join(''),C.new.length,{hot:1}),col('cook',C.cook.map(card).join(''),C.cook.length),col('hold',C.hold.map(card).join(''),C.hold.length),col('ready',C.ready.map(card).join(''),C.ready.length),col('served',C.served.map(card).join(''),C.served.length)])}
<details class="soldout"><summary>Sold out <span class="kc-n num">${out.filter(x=>!x.ok).length}</span></summary><div class="so-l">${out.map(x=>`<div class="ln sm"><span>${esc(x.n)}</span><button class="btn sm ${x.ok?'':'pri'}" data-a="togItem" data-id="${x.id}">${x.ok?'Mark sold out':'Sold out · restock'}</button></div>`).join('')}</div></details>`}
const stBoard={can(id,from,to){if(from=='soon')return'The cashier has not approved this round yet';if(to=='soon')return'An approved ticket cannot go back to the cashier';return true},move(id,to){A.kmove(id+'|'+to)}};
BOARD.kitchen=stBoard;BOARD.bar=stBoard;
/* ---------- cashier: order board ----------
   One card per round while the cashier, bar and kitchen work on it, then one card per bill until it is paid.
   Cards are keyed o:<round id>. A bill card takes the key of its last approved round, so a card slides from column to column.
   The cashier only approves or rejects here. The bar and kitchen mark tickets ready, waiters serve and take payment. */
BOARD.orders={can(id,from,to){if(from!='pend')return'The bar, kitchen and waiters move rounds on from here';return to=='prep'?true:'Drop it on Preparing to approve it. To send it back, use Reject'},move(id){A.approve(id)}};
const OCOL=[['pend','Awaiting approval','Approve','You approve or reject'],['prep','Preparing','Preparing','Bar and kitchen'],['ready','Ready','Ready','Waiter to serve'],['pay','Served, awaiting payment','To pay','Waiter takes payment'],['paid','Paid','Paid','Closed today']];
const SLA={pend:[3,5],prep:[8,15],ready:[3,6],pay:[45,90]};
const PHONE=matchMedia('(max-width:600px)');
const merge=rs=>{const o=new Map();rs.forEach(r=>r.items.forEach(i=>o.set(i.m,(o.get(i.m)||0)+i.q)));return[...o].map(([m,q])=>({m,q}))};
const isum=items=>items.map(i=>i.q+'× '+M_(i.m).n).join(' · ');
const tixB=k=>`<span class="badge ${k.st=='ready'?'b-ready':k.st=='served'?'b-n':'b-prep'}">${k.id}</span>`;
function board(){const C={pend:[],prep:[],ready:[],pay:[],paid:[]};
for(const b of S.bills){const ap=b.rounds.filter(r=>r.st=='approved'),lastK=ap.length?ap[ap.length-1].id:null;
if(b.open){b.rounds.forEach((r,i)=>{if(r.st!='pending'&&r.st!='approved')return;const s=rSt(r);if(s=='served')return;
const c=s=='pending'?'pend':s=='preparing'?'prep':'ready',since=c=='pend'?(r.sent||r.at):c=='prep'?(r.ap||r.at):Math.min(...r.tix.filter(k=>k.st=='ready').map(k=>k.readyAt||k.at));
C[c].push({c,k:r.id,b,r,n:i+1,since,amt:itemsSum(r.items),items:r.items,tix:r.tix})});
if(ap.length&&!b.rounds.some(r=>r.st=='pending')&&ap.every(r=>rSt(r)=='served')){const tx=ap.flatMap(r=>r.tix);C.pay.push({c:'pay',k:lastK,b,n:0,since:tx.length?Math.max(...tx.map(k=>k.servedAt||k.readyAt||k.at)):b.opened,items:merge(ap),tix:tx})}}
else if(lastK&&(b.closed||0)>=S.day.opened)C.paid.push({c:'paid',k:lastK,b,n:0,since:b.closed,items:merge(ap),tix:ap.flatMap(r=>r.tix)})}
for(const c in C)C[c].sort((x,y)=>c=='paid'?y.since-x.since:x.since-y.since);
return C}
const colOf=(C,k)=>Object.keys(C).find(c=>C[c].some(x=>x.k==k));
function ocard(x,q){const{b,c,r}=x,a=mins(x.since),sla=SLA[c],cls=sla?(a>=sla[1]?'a2':a>=sla[0]?'a1':''):'',mo=money(b),who=esc(first(b.owner));
const head=`<span class="oc-h"><b>${hlt(label(b),q)}</b><span class="oc-age num"${sla?` title="Amber after ${sla[0]} min, red after ${sla[1]} min"`:''}>${c=='paid'?hm(x.since):a+' min'}</span></span><span class="oc-s">${hlt(first(b.owner),q)} · ${x.n?'Round '+x.n+' · ':''}${hlt(b.id,q)}</span>`;
let body,foot;
if(c=='pend'){body=r.items.map(i=>{const it=M_(i.m);return`<span class="oc-l"><span class="li">${pic(it,'th')}<span>${i.q}× ${hlt(it.n,q)}${it.ok?'':' <span class="badge b-bad">Sold out</span>'}</span></span><span class="num mute">${ETB(it.p*i.q)}</span></span>`}).join('');
foot=`<span class="oc-f"><span class="mute sm">Subtotal</span><b class="num">${ETB(x.amt)}</b></span>`}
else{body=`<span class="oc-i${c=='paid'?' one':''}">${hlt(isum(x.items),q)}</span>`;
const nr=b.rounds.filter(y=>y.st=='approved').length;
const left=c=='paid'?[...new Set(mo.pays.map(methOf))].map(m=>`<span class="badge b-n">${esc(m)}</span>`).join('')
:c=='pay'?(b.disc.some(d=>d.st=='wait')?'<span class="badge b-wait">Discount pending</span>':mo.paid?`<span class="badge b-pink">${mo.partPaid.filter(Boolean).length} of ${mo.parts.length} parts paid</span>`:`<span class="mute sm">${nr} round${nr>1?'s':''} served</span>`)
:x.tix.map(tixB).join('');
foot=`<span class="oc-f"><span class="oc-tix">${left}</span><b class="num">${ETB(c=='paid'?mo.paid:c=='pay'?mo.due:x.amt)}</b></span>`}
let act='';
if(c=='pend'){const so=r.items.filter(i=>!M_(i.m).ok).map(i=>M_(i.m).n),why=['Item unavailable'+(so.length?': '+so.join(', '):''),'Wrong table','Needs clarification'];
act=S.rj==r.id?`<div class="rj" data-k="rj:${r.id}"><b class="sm">Why reject? One tap sends it back to ${who}.</b><div class="chipset">${why.map(y=>`<button class="chip bad" data-a="rejectWhy" data-id="${r.id}|${esc(y)}">${esc(y)}</button>`).join('')}</div>${inp('rn-'+r.id,'Or write a reason','For example only 1 Negroni left','enterkeyhint="send"')}<div class="row"><button class="btn ghost" data-a="rjCancel">Cancel</button><button class="btn sp" data-a="rejectWhy" data-id="${r.id}|">Reject</button></div></div>`
:`<div class="oc-a"><button class="btn" data-a="rjOpen" data-id="${r.id}">Reject…</button><button class="btn pri" data-a="approve" data-id="${r.id}" title="Sends drinks to the bar and food to the kitchen">${ic('check')}Approve</button></div>`}
return`<article class="oc oc-${c} ${cls}" data-k="o:${x.k}"${c=='pend'?` data-drag="${x.k}"`:''}><button class="oc-m" data-a="osheet" data-id="${x.k}" data-grab>${head}${body}${foot}</button>${act}</article>`}
function ordersV(){const C=board(),q=F('oq').trim(),nq=norm(q),ow=S.ow||'All',phone=PHONE.matches,cur=S.ocol||'pend';
const hay=x=>norm([label(x.b),x.b.id,sname(x.b.owner),x.b.t?tableOf(x.b.t).s:'Bar',isum(x.items),...x.tix.map(k=>k.id)].join(' '));
const V={};for(const[c]of OCOL)V[c]=C[c].filter(x=>(ow=='All'||x.b.owner==ow)&&(!nq||nq.split(/\s+/).every(t=>hay(x).includes(t))));
const all=OCOL.flatMap(([c])=>C[c]),ws=S.staff.filter(s=>(s.r=='waiter'||s.r=='bartender')&&!s.off);
const EMP={pend:'No rounds waiting. New rounds from waiters and the bar land here.',prep:'Nothing on the bar or kitchen rail.',ready:'Nothing waiting to be served.',pay:'No served bills waiting for payment.',paid:'No bills paid yet today.'};
const nx=C.pend[0],age=nx?mins(nx.since):0,taken=sum(S.payments.filter(p=>p.at>=S.day.opened),p=>p.amt);
const hero=heroV('orders',{sub:'Business day opened '+hm(S.day.opened),h:C.pend.length?`${pl(C.pend.length,'round')} to approve`:'Nothing to approve',
stats:[[age>=SLA.pend[1]?'bad':C.pend.length?'wait':'',nx?age+' min':'—','oldest waiting'],['prep',C.prep.length,'preparing'],['ready',C.ready.length,'ready'],['pink',C.pay.length,'to pay'],['',ETB(taken),'taken today']],
act:(nx?cta('osheet',nx.k,'approve','Review next round',esc(`${label(nx.b)} · ${first(nx.b.owner)} · ${ETB(nx.amt)}`)):'')+cta('dayClose',null,'dayclose','Close the day','','',0,'Close day')});
const col=([c,t,,h])=>{let l=V[c],more=0;if(c=='paid'&&!nq&&l.length>6){more=l.length-6;l=l.slice(0,6)}
return{k:c,t,h,n:V[c].length,hot:c=='pend',body:`${l.map(x=>ocard(x,q)).join('')||`<p class="kc-e">${nq||ow!='All'?'No matches here.':EMP[c]}</p>`}${more?`<button class="btn sm ghost kc-more" data-a="go" data-id="payments">${more} earlier · see Payments</button>`:''}`}};
return hero+`<div class="fbar">${srch('oq','Table, waiter, dish or ticket')}${chips([['All','All',all.length],...ws.map(s=>[s.id,first(s.id),all.filter(x=>x.b.owner==s.id).length])],ow,'ow')}</div>${kanban('orders',OCOL.map(col))}`}
/* review sheet: fix the unsent items (quantity, remove one, clear all) and send, without leaving the menu */
function reviewM(){const b=billById(S.bill),r=b?.rounds.find(x=>x.st=='draft'),W=me().r=='waiter',x=`<button class="btn ghost" data-a="close" aria-label="Close">${ic('x')}</button>`;
if(!r)return`<div class="sheet narrow"><div class="sheet-h"><h2 class="sp">Nothing to review</h2>${x}</div></div>`;
const n=sum(r.items,i=>i.q);
return`<div class="sheet narrow rv"><div class="sheet-h"><h2 class="sp">Review order<small>${esc(label(b))} · ${pl(n,'item')}</small></h2>${x}</div>
<div class="sheet-b">${r.items.map(it=>{const m=M_(it.m);return`<div class="rv-l" data-k="rv:${it.m}">${pic(m,'rv-pic')}<span class="sp"><b>${esc(m.n)}</b><span class="mute sm num">${ETB(m.p)} each</span></span><span class="qty"><button data-a="qty" data-id="${it.m}" data-d="-1" aria-label="One less ${esc(m.n)}">−</button><b class="num" data-pulse>${it.q}</b><button data-a="qty" data-id="${it.m}" data-d="1" aria-label="One more ${esc(m.n)}">+</button></span><b class="num rv-p" data-pulse>${ETB(m.p*it.q)}</b><button class="rx" data-a="lineDel" data-id="${it.m}" aria-label="Remove ${esc(m.n)}">${ic('x')}</button></div>`}).join('')}</div>
<div class="sheet-f"><button class="btn ghost" data-a="cancelRound" data-id="${r.id}">Clear all</button><span class="sp"></span><button class="btn" data-a="close">Add more</button><button class="btn pri" data-a="send">${W?'Send order':'Send to cashier'} · <span class="num" data-pulse>${ETB(itemsSum(r.items))}</span></button></div></div>`}
function serveM(){const V=S.menu.filter(x=>x.g==S.modal.g),x0=V[0],b=S.bill?billById(S.bill):null,dr=b?.rounds.find(r=>r.st=='draft'),q=id=>dr?.items.find(i=>i.m==id)?.q||0,close=`<button class="btn ghost" data-a="close" aria-label="Close">${ic('x')}</button>`;
if(!x0)return`<div class="sheet narrow"><div class="sheet-h"><h2 class="sp">Not on the menu</h2>${close}</div></div>`;
return`<div class="sheet narrow rv sv"><div class="sheet-h">${pic(x0,'rv-pic')}<h2 class="sp">${esc(x0.g)}<small>${esc(x0.d)}</small></h2>${close}</div><div class="sheet-b">${V.map(x=>{const lf=leftOf(x),n=q(x.id);
return`<div class="rv-l sv-l${x.ok?'':' out'}" data-k="sv:${x.id}"><button class="sv-b sp" data-a="add" data-id="${x.id}" ${x.ok?'':'disabled'}><b>${esc(x.sv)}</b><span class="mute sm">${mlTxt(x.ml)}${lf==null?'':' · '+(x.ok&&lf?lf+' left':'none left')}</span></button><b class="num rv-p">${ETB(x.p)}</b>${n?`<span class="qty"><button data-a="qty" data-id="${x.id}" data-d="-1" aria-label="One less ${esc(x.n)}">−</button><b class="num" data-pulse>${n}</b><button data-a="qty" data-id="${x.id}" data-d="1" aria-label="One more ${esc(x.n)}" ${x.ok?'':'disabled'}>+</button></span>`:`<button class="btn sm" data-a="add" data-id="${x.id}" ${x.ok?'':'disabled'}>${ic('plus')}Add</button>`}</div>`}).join('')}</div>
<div class="sheet-f"><span class="mute sm sp">${b?esc(label(b)):''}</span><button class="btn pri" data-a="close">Done</button></div></div>`}
const stnOfRole=r=>r=='bartender'?'bar':r=='kitchen'?'kitchen':null;
function stockV(){const ST=stnOfRole(me().r),pool=S.stock.filter(s=>!ST||s.stn==ST),q=F('sq').trim(),kinds=[...new Set(pool.map(s=>s.kind))],f=S.skf=='low'||kinds.includes(S.skf)?S.skf:'all',low=pool.filter(lowS);
const L=pool.filter(s=>(f=='all'||f=='low'&&lowS(s)||s.kind==f)&&(!q||fuzzy(q,s.n+' '+s.kind))).sort((a,c)=>lowS(c)-lowS(a));
const used=id=>sum((S.pours||[]).filter(p=>p.sid==id&&!p.waste),p=>p.ml),lost=id=>sum((S.pours||[]).filter(p=>p.sid==id&&p.waste),p=>p.ml);
const card=s=>{const pct=s.pack?0:Math.round(s.open/s.size*100),u=used(s.id),w=lost(s.id),lo=lowS(s),K=s.stn=='kitchen';
return`<article class="sk${lo?' low':''}" data-k="sk:${s.id}"><div class="ln"><b>${hlt(s.n,q)}</b>${lo?'<span class="badge b-wait">Low</span>':''}</div><span class="mute sm">${esc(s.kind)}${s.pack?'':' · '+esc(s.unit)}${s.loss?' · '+Math.round(s.loss*100)+'% line loss':''}</span>
${s.pack?`<div class="sk-n"><b class="num big" data-pulse>${s.full}</b><span class="mute sm">${s.full==1?s.unit:pls(s.unit)} · ${+(s.full/s.case).toFixed(1)} ${pls(s.cu)} of ${s.case}</span></div>`
:`<div class="lvl" role="meter" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Open ${esc(s.unit)} ${pct}% left"><i style="width:${pct}%"></i></div><div class="ln sm"><span>Open ${esc(s.unit)} · ${amt(s.open,s)}</span><span class="mute num">${pct}%</span></div><div class="sk-n"><b class="num big" data-pulse>${s.full}</b><span class="mute sm">sealed · about ${yieldOf(s)} ${s.stdL}s in all</span></div>`}
<span class="mute sm">Par ${s.pack?cnt(s.par,s.unit):s.par+' sealed'}${u?` · ${K?'used':'poured'} ${amt(u,s)} this shift`:''}${w?' · waste '+amt(w,s):''}</span>
<div class="row sk-a"><button class="btn sm" data-a="waste" data-id="${s.id}" title="${K?'Spoiled, dropped or sent back':'Spilled, dropped or sent back'}: ${amt(s.std,s)}">Log waste</button>${me().r=='admin'?`<button class="btn sm pri sp" data-a="recv" data-id="${s.id}">${ic('plus')}${s.case>1?pl(1,s.cu)+' of '+s.case:'1 '+esc(s.unit)}</button>`:''}</div></article>`};
return`<div class="sk-top">${srch('sq','Search stock','aria-label="Search stock"')}${chips([['all','All',pool.length],['low','Low',low.length],...kinds.map(k=>[k,k,pool.filter(s=>s.kind==k).length])],f,'skf')}</div>
<div class="skg" data-k="skg:${f}" data-noexit>${L.map(card).join('')||'<div class="empty">No stock matches.</div>'}</div>`}
function rndM(){const f=findRound(S.modal.id),x=`<button class="btn ghost" data-a="close" aria-label="Close">${ic('x')}</button>`;if(!f)return`<div class="sheet narrow"><div class="sheet-h"><h2 class="sp">Order not found</h2>${x}</div></div>`;
const[b,r]=f,i=b.rounds.indexOf(r),W=me().r=='waiter',can=b.owner==S.u,st=rSt(r),n=sum(r.items,y=>y.q);
return`<div class="sheet narrow rv"><div class="sheet-h"><h2 class="sp">${W?'Sent ':'Round '}${i+1}<small>${esc(label(b))} · ${pl(n,'item')} · sent ${hm(r.sent||r.at)}${r.ap?' · approved '+hm(r.ap):''}</small></h2>${bd(st)}${x}</div>
<div class="sheet-b">${r.items.map(it=>{const m=M_(it.m);return`<div class="rv-l">${pic(m,'rv-pic')}<span class="sp"><b>${it.q}× ${esc(m.n)}</b><span class="mute sm num">${ETB(m.p)} each · ${m.stn=='bar'?'Bar':'Kitchen'}</span></span><b class="num rv-p">${ETB(m.p*it.q)}</b></div>`}).join('')}
<div class="ln rv-tot"><span>Total</span><b class="num">${ETB(itemsSum(r.items))}</b></div>
${r.st=='rejected'?`<p class="rv-why">${ic('x')}${esc(r.why)}</p>`:''}
${r.tix.length?`<div class="rv-tix">${r.tix.map(k=>`<div class="ln"><span>${ic(k.stn=='bar'?'glass':'pot','ic stn')} ${k.id} · ${k.items.map(y=>y.q+'× '+M_(y.m).n).join(', ')}</span>${k.st=='ready'&&can?`<button class="btn sm ok" data-a="serve" data-id="${k.id}">${ic('check')}${W?'Picked up':'Served'}</button>`:k.st=='preparing'&&can&&!stnOfRole(me().r)?(k.rush?`<span class="badge b-wait">Chased ${hm(k.rush)}</span>`:`<button class="btn sm" data-a="rush" data-id="${k.id}">${ic('calls')}Chase</button>`):`<span class="badge ${k.st=='ready'?'b-ready':k.st=='served'?'b-n':k.ph=='hold'?'b-wait':'b-prep'}">${tixSt(k)}${k.ph=='hold'&&k.hold?' · '+esc(k.hold):''}</span>`}</div>`).join('')}</div>`:''}
${r.st=='pending'?'<p class="mute sm">The cashier checks every round before the bar or kitchen sees it.</p>':''}</div>
<div class="sheet-f">${can&&CANX.has(r.st)?`<button class="btn ghost" data-a="cancelRound" data-id="${r.id}">Cancel round</button>`:''}<span class="sp"></span>${can&&r.st=='rejected'?`<button class="btn pri" data-a="editRound" data-id="${r.id}">Edit and resend</button>`:'<button class="btn" data-a="close">Close</button>'}</div></div>`}
function ordM(){const f=findRound(S.modal.id),x=`<button class="btn ghost" data-a="close" aria-label="Close">${ic('x')}</button>`;if(!f)return`<div class="sheet narrow"><div class="sheet-h"><h2 class="sp">Order not found</h2>${x}</div></div>`;
const[b,fr]=f,mo=money(b),c=colOf(board(),fr.id),who=esc(first(b.owner)),BC={pend:'b-wait',prep:'b-prep',ready:'b-ready',pay:'b-pink',paid:'b-n'};
const tl=k=>k.st=='preparing'?`Preparing · ${mins(k.at)} min`:k.st=='ready'?`Ready ${hm(k.readyAt||k.at)} · waiting for ${who}`:`Served ${hm(k.servedAt||k.readyAt||k.at)}`;
const rb=(r,i)=>{const when=r.st=='pending'?`Sent ${hm(r.sent||r.at)} · waiting ${mins(r.sent||r.at)} min`:r.st=='rejected'?'Sent back to '+who:`${r.sent?'Sent '+hm(r.sent)+' · ':''}Approved ${hm(r.ap||r.at)}`;
return`<section class="odr ${r.id==fr.id&&c!='pay'&&c!='paid'?'on':''}" data-k="od:${r.id}"><div class="ln"><b>Round ${i+1}</b>${bd(rSt(r))}</div><span class="mute sm">${when}</span>${r.items.map(it=>`<div class="ln sm"><span>${ic(M_(it.m).stn=='bar'?'glass':'pot','ic stn')} ${it.q}× ${esc(M_(it.m).n)}</span><span class="num mute">${ETB(M_(it.m).p*it.q)}</span></div>`).join('')}${r.why?`<p class="sm" style="color:var(--red);margin:0">${esc(r.why)}</p>`:''}${r.tix.length?`<div class="odt">${r.tix.map(k=>`<div class="ln sm">${tixB(k).replace('</span>',' · '+(k.stn=='bar'?'Bar':'Kitchen')+'</span>')}<span class="mute">${tl(k)}</span></div>`).join('')}</div>`:''}</section>`};
const pend=sum(b.rounds.filter(r=>r.st=='pending'),r=>itemsSum(r.items));
const tot=`<div class="tot"><div class="ln"><span class="mute">Approved items</span><span class="num">${ETB(mo.gross)}</span></div>${pend?`<div class="ln"><span class="mute">Not yet approved</span><span class="num">${ETB(pend)}</span></div>`:''}${mo.compAmt+mo.disc?`<div class="ln"><span class="mute">Discounts</span><span class="num">−${ETB(mo.compAmt+mo.disc)}</span></div>`:''}${mo.paid?`<div class="ln"><span class="mute">Paid</span><span class="num">−${ETB(mo.paid)}</span></div>`:''}<div class="ln"><span>${b.open?'Due':'Balance'}</span><span class="big num">${ETB(mo.due)}</span></div></div>`;
const pays=mo.pays.length?`<div><h3 style="margin-bottom:4px">Payments</h3>${mo.pays.map(p=>`<div class="ln sm" style="padding:7px 0;border-bottom:1px solid var(--line)"><span>${hm(p.at)} · ${esc(p.m)}${p.ref?' · '+esc(p.ref):''} · ${esc(first(p.by))}</span><span class="num"><b>${ETB(p.amt)}</b>${p.tip?` <span class="mute">+${ETB(p.tip)} tip</span>`:''}</span></div>`).join('')}</div>`:'';
const act=fr.st=='pending'?`<div class="row"><button class="btn" data-a="sheetRj" data-id="${fr.id}">Reject…</button><button class="btn pri sp" data-a="sheetOk" data-id="${fr.id}">${ic('check')}Approve and send</button></div>`:`<p class="mute sm" style="margin:0">${c=='paid'?'Paid and closed. Read only.':`Read only. The bar and kitchen mark tickets ready. ${who} serves them and takes payment.`}</p>`;
return`<div class="sheet narrow"><div class="sheet-h"><div class="sp"><h2>${esc(label(b))}</h2><span class="mute sm">${b.id} · ${esc(sname(b.owner))} · opened ${hm(b.opened)}${b.guests?' · '+b.guests+' guests':''}</span></div>${c?`<span class="badge ${BC[c]}">${c=='pay'?'Awaiting payment':OCOL.find(o=>o[0]==c)[1]}</span>`:''}${x}</div><div class="sheet-b od">${b.rounds.map((r,i)=>r.st=='draft'?'':rb(r,i)).join('')}${tot}${pays}${act}</div></div>`}
const methOf=p=>p.m.startsWith('Room')?'Charge to room':p.m;
function paymentsV(){const all=S.payments.filter(p=>p.at>=S.day.opened),by={};all.forEach(p=>{const k=methOf(p);by[k]=(by[k]||0)+p.amt});
const f=S.pmf,q=norm(F('pmq').trim()),ps=all.filter(p=>(f=='All'||methOf(p)==f)&&(!q||norm(p.label+' '+p.m+' '+p.ref+' '+sname(p.by)).includes(q)));
const kb=(k,lab,v,hero)=>`<button class="kpi kpi-b ${hero?'hero':''} ${f==k?'on':''}" data-a="pmf" data-id="${k}" aria-pressed="${f==k}"><div class="mute ${hero?'':'sm'}">${lab}</div><div class="v num">${ETB(v)}</div></button>`;
const open=S.bills.filter(b=>b.open).length,cash=sum(all.filter(p=>p.m=='Cash'),p=>p.amt+p.tip);
const hero=heroV('payments',{sub:`${pl(all.length,'payment')} since ${hm(S.day.opened)}`,h:`${ETB(sum(all,p=>p.amt))} taken today`,
stats:[['',ETB(sum(all,p=>p.tip)),'in tips'],['',ETB(S.day.float+cash),'expected in the drawer'],[open?'wait':'ready',open,open==1?'bill still open':'bills still open']],
act:cta('dayClose',null,'dayclose','Close the day',open?pl(open,'bill')+' to close first':'Count the drawer and close')});
return hero+`<div class="kpis">${kb('All','Taken this business day',sum(all,p=>p.amt),1)}${Object.entries(by).map(([k,v])=>kb(k,k,v)).join('')}</div>
<div class="fbar">${srch('pmq','Bill, reference or staff')}<span class="mute sm">${ps.length} of ${all.length} payments${f!='All'?` · ${esc(f)} <button class="btn sm ghost" data-a="pmf" data-id="All">Show all</button>`:''}</span></div>
<div class="card scroll"><table class="stack"><thead><tr><th>Time</th><th>Bill</th><th>Method</th><th>Reference</th><th>Staff</th><th class="r">Tip</th><th class="r">Amount</th></tr></thead><tbody>${ps.map(p=>`<tr data-k="p:${p.id}"><td class="num">${hm(p.at)}</td><td>${hlt(p.label,q)}</td><td>${esc(p.m)}${p.manual?' <span class="badge b-wait">Manual</span>':''}</td><td class="mute">${p.ref?hlt(p.ref,q):'—'}</td><td>${esc(first(p.by))}</td><td class="r num">${p.tip?ETB(p.tip):'—'}</td><td class="r num"><b>${ETB(p.amt)}</b></td></tr>`).join('')||`<tr><td colspan="7"><div class="empty" style="border:0">No payments match.</div></td></tr>`}</tbody></table></div>`}
function daycloseV(){const open=S.bills.filter(b=>b.open),cash=sum(S.payments.filter(p=>p.at>=S.day.opened&&p.m=='Cash'),p=>p.amt+p.tip),exp=S.day.float+cash,cnt=Math.round(parseFloat(F('counted','').replace(/,/g,''))*100),diff=isNaN(cnt)?null:cnt-exp;
return`<div class="cols"><div class="card"><h2>1. Close every bill and tab</h2><p class="mute">The day can't close while anything is open.</p>${open.map(b=>`<div class="ln" style="padding:8px 0;border-bottom:1px solid var(--line)"><span>${esc(label(b))} <span class="mute sm">· ${esc(first(b.owner))}</span></span><b class="num">${ETB(money(b).due)}</b></div>`).join('')||'<p class="badge b-ready">Everything is closed</p>'}</div>
<div class="card"><h2>2. Count the cash drawer</h2><div class="ln" style="padding:8px 0"><span class="mute">Opening float</span><span class="num">${ETB(S.day.float)}</span></div><div class="ln" style="padding:8px 0"><span class="mute">Cash payments and tips</span><span class="num">${ETB(cash)}</span></div><div class="ln" style="padding:8px 0;border-top:1px solid var(--line)"><b>Expected in drawer</b><b class="num">${ETB(exp)}</b></div>
${inp('counted','Counted cash (ETB)','For example 5,100','inputmode="decimal" data-live')}
${diff!==null?`<p class="badge ${diff?'b-bad':'b-ready'}" style="margin-top:10px">${diff==0?'Drawer matches':diff<0?ETB(-diff)+' short':ETB(diff)+' over'}</p>`:''}
${diff?`<div style="margin-top:10px">${inp('cnote','Explain the difference','Required')}</div>`:''}
<button class="btn pri" style="width:100%;margin-top:12px" data-a="closeDay">Close business day</button></div></div>`}
/* ---------- front desk: the room map ----------
   Like picking seats at the cinema: every room is a cell, floor by floor, coloured by what it is on the chosen night.
   Tap a cell for the guest, the folio and the next step (check in, check out, walk in, book). The legend filters the map. */
const RMS={free:'Free',arr:'Arriving',booked:'Booked',occ:'In house',due:'Due out',dirty:'Not ready',ooo:'Out of order'};
const covers=(s,d)=>['in','booked'].includes(s.st)&&s.in<=d&&d<s.out;
function roomAt(r,d){const sy=S.stays.find(s=>s.room==r.no&&covers(s,d)),due=d==0&&S.stays.find(s=>s.room==r.no&&s.st=='in'&&s.out==0);
if(r.st=='ooo')return{k:'ooo'};if(sy)return{k:sy.st=='in'?'occ':sy.in==d?'arr':'booked',sy};if(due)return{k:'due',sy:due};
if(d==0&&r.st!='ready'&&r.st!='occ')return{k:'dirty'};return{k:'free'}}
/* is the room taken on any night from a up to b? */
const clash=(no,a,b,skip)=>S.stays.some(y=>y!==skip&&y.room==no&&['in','booked'].includes(y.st)&&y.in<b&&a<y.out);
const nightLine=(type,d)=>({d,k:'night',desc:'Night, '+RT[type][0],amt:RT[type][1]});
function roomsV(){const d=S.rmDay||0,f=S.rmf||'all',today=S.stays.filter(s=>s.st=='booked'&&s.in==0),dep=S.stays.filter(s=>s.st=='in'&&s.out==0);
const occ=S.rooms.filter(r=>r.st=='occ').length,at=S.rooms.map(r=>[r,roomAt(r,d)]),cnt=k=>at.filter(([,x])=>x.k==k).length;
const loose=S.stays.filter(s=>s.st=='booked'&&!s.room&&covers(s,d));
const a0=today[0],d0=dep[0];
const hero=heroV('rooms',{sub:dayName(0),h:`${occ} of ${pl(S.rooms.length,'room')} in house`,
stats:[['pink',today.length,today.length==1?'arrival left':'arrivals left'],['',dep.length,dep.length==1?'departure left':'departures left'],['ready',S.rooms.filter(r=>r.st=='ready'&&!S.stays.some(s=>s.room==r.no&&covers(s,0))).length,'free and ready'],['bad',S.rooms.filter(r=>r.st=='dirty').length,'dirty']],
act:(a0?cta('stay',a0.id,'user','Check in '+esc(a0.g),`${RT[a0.type][0]} · ${pl(a0.out-a0.in,'night')}`):d0?cta('stay',d0.id,'out','Check out '+esc(d0.g),`Room ${d0.room} · balance ${ETB(bal(d0))}`):'')+cta('palOpen',null,'search','Find a guest','','',0,'Find')});
const days=`<div class="rm-days" role="tablist" aria-label="Night">${[0,1,2,3,4,5,6].map(x=>`<button role="tab" class="rm-day${x==d?' on':''}" aria-selected="${x==d}" data-a="rmDay" data-id="${x}"><b>${x==0?'Tonight':x==1?'Tomorrow':dayName(x).split(',')[0]}</b><small>${dayName(x).split(', ')[1]||dayName(x)}</small><span class="num">${S.rooms.filter(r=>roomAt(r,x).k=='free').length} free</span></button>`).join('')}</div>`;
const legend=`<div class="rm-lg" aria-label="Show only">${['all',...Object.keys(RMS)].filter(k=>k=='all'||cnt(k)||(k=='free')).map(k=>`<button class="lg lg-${k}${f==k?' on':''}" aria-pressed="${f==k}" data-a="rmf" data-id="${k}">${k=='all'?'':'<i></i>'}${k=='all'?'All rooms':RMS[k]} <small class="num">${k=='all'?S.rooms.length:cnt(k)}</small></button>`).join('')}</div>`;
const cell=([r,x])=>{const g=x.sy?.sur||'',lab=`Room ${r.no}, ${RT[r.type][0]}, ${RMS[x.k]}${x.sy?', '+x.sy.g:''}`;
return`<button class="cell s-${x.k}${f!='all'&&f!=x.k?' dim':''}" data-k="rm:${r.no}" data-a="roomOpen" data-id="${r.no}" aria-label="${esc(lab)}" title="${esc(lab)}"><b class="num">${r.no}</b><small>${x.k=='ooo'?'Out':x.k=='dirty'?(r.st=='cleaning'?'Cleaning':'Dirty'):esc(g)||'&nbsp;'}</small></button>`};
const floors=[...new Set(S.rooms.map(r=>r.no[0]))].map(fl=>{const rs=at.filter(([r])=>r.no[0]==fl),types=[...new Set(rs.map(([r])=>r.type))];
return`<div class="fl"><div class="fl-h"><b>Floor ${fl}</b><small>${types.map(t=>`${RT[t][0]} · ${ETB(RT[t][1])}`).join('<br>')}</small><small class="num">${rs.filter(([,x])=>x.k=='free').length} free</small></div><div class="cells">${rs.map(cell).join('')}</div></div>`}).join('');
return hero+`<section class="rmap" aria-label="Room map">${days}${legend}${loose.length?`<div class="rm-loose">${ic('info')}<span><b>${pl(loose.length,'booking')} without a room</b> ${loose.map(s=>`${esc(s.g)} (${RT[s.type][0]})`).join(', ')}. Tap a free room of that type to put them there.</span></div>`:''}
<div class="smap"><div class="lobby" aria-hidden="true">Reception and lifts</div>${floors}</div></section>
<div class="cols" style="margin-top:20px"><div class="card"><h3>Arriving today</h3>${today.map(s=>`<div class="ln" style="padding:10px 0;border-bottom:1px solid var(--line)"><span><b>${esc(s.g)}</b><br><span class="mute sm">${RT[s.type][0]}${s.room?' · room '+s.room:' · no room yet'} · ${pl(s.out-s.in,'night')}</span></span><button class="btn pri sm" data-a="stay" data-id="${s.id}">Check in</button></div>`).join('')||'<p class="mute">No more arrivals.</p>'}</div>
<div class="card"><h3>Leaving today</h3>${dep.map(s=>`<div class="ln" style="padding:10px 0;border-bottom:1px solid var(--line)"><span><b>${esc(s.g)}</b> · room ${s.room}<br><span class="mute sm">Balance ${ETB(bal(s))}</span></span><button class="btn sm" data-a="stay" data-id="${s.id}">Open folio</button></div>`).join('')||'<p class="mute">No more departures.</p>'}</div></div>`}
/* one room: who is in it on the chosen night, what comes next, and the action that fits */
function roomM(){const r=S.rooms.find(x=>x.no==S.modal.id),d=S.rmDay||0,x=roomAt(r,d),sy=x.sy,close=`<button class="btn ghost" data-a="close" aria-label="Close">${ic('x')}</button>`,when=d==0?'tonight':'on '+dayName(d);
const next=S.stays.filter(s=>s.room==r.no&&['in','booked'].includes(s.st)&&s.out>d&&s!==sy).sort((a,b)=>a.in-b.in).slice(0,4);
const loose=S.stays.filter(s=>s.st=='booked'&&!s.room&&s.type==r.type&&covers(s,d)&&!clash(r.no,s.in,s.out,s));
const upto=next.find(s=>s.in>d)?.in,maxN=upto?upto-d:99;
const guest=s=>`<div class="rm-g"><div class="ln"><b>${esc(s.g)}</b>${bd(s.st=='in'?'seated':'booked').replace('Seated','In house')}</div><span class="mute sm">${dayName(s.in)} to ${dayName(s.out)} · ${pl(s.out-s.in,'night')} · ${esc(s.ph)}${s.idn?' · ID '+esc(s.idn):''}</span>${s.st=='in'?`<span class="sm">Balance <b class="num">${ETB(bal(s))}</b></span>`:''}</div>`;
let body='',foot='';
if(x.k=='ooo')body=`<p class="rm-note s-ooo">${ic('x')}Out of order: ${esc(r.note||'no note')}. It can't be sold until housekeeping marks it fixed.</p>`;
else if(x.k=='dirty')body=`<p class="rm-note">Housekeeping: ${r.st=='cleaning'?'being cleaned now':'dirty, waiting for a clean'}. It can be sold once it is marked ready.</p>`;
if(sy){body+=guest(sy);
if(x.k=='occ')foot=`<button class="btn pri" data-a="stay" data-id="${sy.id}">Open folio</button>`;
if(x.k=='due')foot=`<button class="btn pri" data-a="stay" data-id="${sy.id}">${bal(sy)>0?'Take payment and check out':'Check out'}</button>`;
if(x.k=='arr'&&d==0)foot=r.st=='ready'?`<button class="btn pri" data-a="stayAt" data-id="${sy.id}|${r.no}">Check in ${esc(sy.g.split(' ')[0])}</button>`:'<span class="mute sm">Check-in opens once housekeeping marks the room ready.</span>';
if(x.k=='booked'||x.k=='arr'&&d>0)foot=`<button class="btn" data-a="stay" data-id="${sy.id}">Open booking</button>`}
if(x.k=='free'){const nk=Math.min(+(F('wk')||1),maxN);
body+=`${loose.length?`<div class="rm-g"><b>Waiting for a ${RT[r.type][0].toLowerCase()}</b>${loose.map(s=>`<div class="ln"><span>${esc(s.g)} · ${pl(s.out-s.in,'night')}</span>${d==0&&r.st=='ready'&&s.in==0?`<button class="btn sm pri" data-a="stayAt" data-id="${s.id}|${r.no}">Check in here</button>`:`<button class="btn sm" data-a="assign" data-id="${s.id}|${r.no}">Put in ${r.no}</button>`}</div>`).join('')}</div>`:''}
<h3 class="rm-sub">${d==0?'Walk-in':'Book for '+dayName(d)}</h3><div class="grid2">${inp('wn','Guest name','Full name')}${inp('wp','Phone','09…','inputmode="tel"')}</div>${d==0?inp('wid','ID or passport number','Required to check in'):''}
<div class="fld"><span class="sm mute">Nights${upto?` · free until ${dayName(upto)}`:''}</span>${chips([1,2,3,4,5,7].filter(n=>n<=maxN).map(n=>[String(n),pl(n,'night'),ETB(RT[r.type][1]*n)]),String(nk),'wk')}</div>`;
foot=d==0&&r.st!='ready'?'<span class="mute sm">Not ready yet: housekeeping is on it.</span>':`<button class="btn pri" data-a="walkIn" data-id="${r.no}">${d==0?'Check in walk-in':'Save booking'} · ${ETB(RT[r.type][1]*nk)}</button>`}
return`<div class="sheet narrow rm-sheet"><div class="sheet-h"><span class="cell s-${x.k} mini" aria-hidden="true"><b class="num">${r.no}</b></span><h2 class="sp">Room ${r.no}<small>${RT[r.type][0]} · ${ETB(RT[r.type][1])} a night · sleeps ${RT[r.type][2]}</small></h2><span class="badge lgb-${x.k}">${RMS[x.k]} ${when}</span>${close}</div>
<div class="sheet-b" style="display:flex;flex-direction:column;gap:12px">${body}${next.length?`<div><h3 class="rm-sub">Coming up</h3>${next.map(s=>`<button class="ln rm-n" data-a="stay" data-id="${s.id}"><span><b>${esc(s.g)}</b><br><span class="mute sm">${dayName(s.in)} to ${dayName(s.out)}</span></span>${bd(s.st=='in'?'seated':'booked').replace('Seated','In house')}</button>`).join('')}</div>`:''}</div>
${foot?`<div class="sheet-f"><span class="sp"></span>${foot}</div>`:''}</div>`}
const bal=s=>sum(s.folio,x=>x.k=='pay'?-x.amt:x.amt);
function requestsV(){return`<div class="cols">${S.requests.map(q=>{const room=q.k=='room',av=room?freeRooms(q.type,q.in,q.out).length:1;
return`<div class="card" data-k="q:${q.id}"><div class="ln"><h3>${room?'Room request':'Lounge request'}</h3><span class="badge ${av?'b-ready':'b-bad'}">${av?'Available':'Not available'}</span></div><p style="margin:8px 0"><b>${esc(q.n)}</b> · ${esc(q.ph)}<br>${room?`${RT[q.type][0]} · ${dayName(q.in)} to ${dayName(q.out)} · ${q.g} guests`:`${q.sec} · ${dayName(q.day)} at ${q.time} · ${q.g} guests`}</p>${q.note?`<p class="mute sm" style="margin:0 0 10px">“${esc(q.note)}”</p>`:''}<span class="mute sm">Sent ${dur(q.at)} ago from the website</span>${inp('dr-'+q.id,'Reason, if declining','For example fully booked')}<div class="chipset" style="margin-top:8px">${['Fully booked','Could not reach guest','Dates not available'].map(x=>`<button class="chip" data-a="fill" data-id="dr-${q.id}|${x}">${x}</button>`).join('')}</div><div class="row" style="margin-top:10px"><button class="btn" data-a="declineReq" data-id="${q.id}">Decline</button><button class="btn ${room?'':'pri'} sp" data-a="confirmReq" data-id="${q.id}" ${av?'':'disabled'}>Confirm after calling guest</button></div>${room&&av?(S.dc?.on=='dep'&&S.dc.id==q.id?`<div class="dep"><h3>One-night deposit</h3>${dcPanel()}</div>`:`<div class="dep"><span class="sm"><b>Or hold it with a deposit</b> · one night, ${ETB(RT[q.type][1])}, charged to ${esc(q.ph)}</span>${chips(Object.keys(WALLET).map(x=>[q.id+'|'+x,x]),q.id+'|'+F('dm-'+q.id,'Telebirr'),'dmSet')}<button class="btn pri" data-a="depReq" data-id="${q.id}" ${S.dc?'disabled':''}>Send deposit charge</button></div>`):''}</div>`}).join('')||'<div class="empty">No open requests. Requests from the website land here.</div>'}</div>`}
/* a confirmed website request becomes a booking, with or without a deposit */
function bookReq(q){const r=freeRooms(q.type,q.in,q.out)[0],st={id:rid('S'),g:q.n,sur:q.n.split(' ').pop(),ph:q.ph,type:q.type,room:r.no,in:q.in,out:q.out,st:'booked',folio:[]};S.stays.push(st);S.requests=S.requests.filter(x=>x!==q);audit('Request confirmed',q.n);return st}
const freeRooms=(type,a,b)=>S.rooms.filter(r=>r.type==type&&r.st!='ooo'&&!S.stays.some(s=>s.room==r.no&&['in','booked'].includes(s.st)&&s.in<b&&a<s.out));
/* front desk Bookings: website requests to call back, next to tonight's lounge list. New lounge bookings open in a sheet. */
function bookingsV(){const ls=S.res.filter(r=>r.st=='booked'),seated=S.res.filter(r=>r.st=='seated').length,nq=S.requests.length;
return heroV('bookings',{sub:pl(S.res.length,'lounge booking')+' tonight',h:nq?`${pl(nq,'request')} to call back`:'No requests waiting',
stats:[['wait',nq,nq==1?'website request':'website requests'],['pink',ls.length,'still to arrive'],['ready',seated,'seated'],['',sum(ls,r=>r.g),'guests expected']],
act:cta('newRes',null,'plus','New lounge booking','Table, time and guests')})+`<div class="bk2"><section aria-label="Website requests"><h2>Website requests <span class="kc-n num${nq?' hot':''}" data-pulse>${nq}</span></h2>${requestsV()}</section><section aria-label="Lounge tonight"><h2>Lounge tonight <span class="kc-n num" data-pulse>${S.res.length}</span></h2>${loungeList()}</section></div>`}
function resM(){return`<div class="sheet narrow"><div class="sheet-h"><div class="sp"><h2>New lounge booking</h2><span class="mute sm">Tonight, ${dayName(0)}</span></div><button class="btn ghost" data-a="close" aria-label="Close">${ic('x')}</button></div><div class="sheet-b">${resForm()}</div></div>`}
function closeM(){return`<div class="sheet"><div class="sheet-h"><div class="sp"><h2>Close the day</h2><span class="mute sm">Business day opened ${hm(S.day.opened)} · ${esc(sname(S.u))}</span></div><button class="btn ghost" data-a="close" aria-label="Close">${ic('x')}</button></div><div class="sheet-b">${daycloseV()}</div></div>`}
function resForm(){
return`<form data-f="newRes"><div class="grid2">${inp('rn','Guest name','Full name')}${inp('rp','Phone','0911 555 000')}<label>Table<select id="rt">${S.tables.filter(t=>t.s!='Bar').map(t=>`<option value="${t.id}" ${F('rt')==t.id?'selected':''}>${t.n} · ${t.seats} seats</option>`).join('')}</select></label><div>${inp('rtime','Time today','21:30')}<div class="chipset" style="margin-top:6px">${['20:00','20:30','21:00','21:30','22:00'].map(x=>`<button type="button" class="chip ${F('rtime')==x?'on':''}" data-a="fill" data-id="rtime|${x}">${x}</button>`).join('')}</div></div>${inp('rg','Guests','4','inputmode="numeric"')}</div><button class="btn pri" style="margin-top:16px;width:100%;min-height:52px">Save booking</button></form>`}
function loungeList(){const cols=[['booked','Booked','Still to arrive'],['seated','Seated','At their table, bill open'],['noshow','No-show','Did not come'],['cancelled','Cancelled','Called to cancel']];
return kanban('lounge',cols.map(([k,l,h])=>{const ls=S.res.filter(r=>r.st==k).sort((a,b)=>a.at-b.at);
return{k,t:l,h,n:ls.length,body:ls.map(r=>`<div class="room res" data-k="res:${r.id}"${k=='seated'?'':` data-drag="${r.id}"`}><div class="ln"><b class="num">${hm(r.at)}</b><span class="mute sm">${tableOf(r.t).n} · ${pl(r.g,'guest')}</span></div><span>${esc(r.n)}</span><span class="mute sm">${esc(r.ph)}</span>${k=='booked'?`<div class="row"><button class="btn sm pri" data-a="seat" data-id="${r.id}">Seat</button><button class="btn sm" data-a="noshow" data-id="${r.id}">No-show</button><button class="btn sm ghost" data-a="cancelRes" data-id="${r.id}">Cancel</button></div>`:k=='seated'?'':`<button class="btn sm" data-a="rebook" data-id="${r.id}">Back to booked</button>`}</div>`).join('')||'<p class="kc-e">None</p>'}}))}
BOARD.lounge={can(id,from,to){if(from=='seated')return'Seated guests leave when their bill is paid';return true},move(id,to){A[{seated:'seat',noshow:'noshow',cancelled:'cancelRes',booked:'rebook'}[to]](id)}};
function hkV(){const arr=no=>S.stays.some(s=>s.st=='booked'&&s.in==0&&s.room==no)||(S.rooms.find(r=>r.no==no).type=='std'&&S.stays.some(s=>s.st=='booked'&&s.in==0&&!s.room));
const cols=[['dirty','Dirty','Guest left, needs cleaning'],['cleaning','Cleaning','Being cleaned now'],['ready','Ready','Clean, ready for check-in'],['ooo','Out of order','Broken, kept off sale'],['occ','Occupied','Moves to Dirty at check-out']];
const act={dirty:['clean','Start cleaning'],cleaning:['readyRoom','Mark ready'],ooo:['fixed','Fixed, mark dirty']};
return kanban('hk',cols.map(([k,l,h])=>{const rs=S.rooms.filter(r=>r.st==k).sort((a,b)=>arr(b.no)-arr(a.no)||a.no.localeCompare(b.no));
return{k,t:l,h,n:rs.length,hot:k=='dirty',body:rs.map(r=>`<div class="room" data-k="hk:${r.no}"${k=='occ'?'':` data-drag="${r.no}"`}><div class="ln"><b>${r.no}</b>${arr(r.no)&&k!='ready'&&k!='occ'?'<span class="badge b-pink">Arrival today</span>':''}</div><span class="mute sm">${RT[r.type][0]}</span>${r.note&&k=='ooo'?`<span class="sm" style="color:var(--red)">${esc(r.note)}</span>`:''}${act[k]?`<button class="btn ${k=='cleaning'?'ok':''}" data-a="${act[k][0]}" data-id="${r.no}">${act[k][1]}</button>`:''}${k=='ready'||k=='dirty'?`<button class="btn sm ghost" data-a="oooForm" data-id="${r.no}">Report a problem</button>`:''}</div>`).join('')||'<p class="kc-e">None</p>'}}))}
BOARD.hk={can(no,from,to){if(to=='occ')return'A room becomes occupied at check-in';if(from=='ooo'&&to!='dirty')return'Mark it fixed first: it goes to Dirty for a clean';if(from=='dirty'&&to=='ready')return'Start cleaning first';return true},
move(no,to){const r=S.rooms.find(x=>x.no==no);if(to=='ooo')return A.oooForm(no);if(r.st=='ooo')return A.fixed(no);if(to=='cleaning'&&r.st=='dirty')return A.clean(no);if(to=='ready')return A.readyRoom(no);snap();r.st=to;render();toast('Room '+no+' moved to '+to,{undo:true})}};
function dashV(){const ps=S.payments.filter(p=>p.at>=S.day.opened),rev=sum(ps,p=>p.amt),tips=sum(ps,p=>p.tip),bar=sum(ps,p=>p.bar),nights=sum(S.stays.flatMap(s=>s.folio),x=>x.k=='night'&&x.d==0?x.amt:0),open=S.bills.filter(b=>b.open);
const tix=S.bills.filter(b=>b.open).flatMap(b=>b.rounds.flatMap(r=>r.tix)).filter(k=>k.st=='preparing');
const rows=(o,tot)=>Object.entries(o).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`<div class="ln"><span>${esc(k)}</span><b class="num">${ETB(v)}</b></div><div class="meter"><i style="width:${tot?v/tot*100:0}%"></i></div>`).join('');
const bm={},bs={};ps.forEach(p=>{const k=p.m.startsWith('Room')?'Charge to room':p.m;bm[k]=(bm[k]||0)+p.amt;bs[p.sec]=(bs[p.sec]||0)+p.amt});
return`<div class="kpis"><div class="kpi hero"><div class="mute">Food and drink revenue</div><div class="v num">${ETB(rev)}</div><span class="sm">Tips ${ETB(tips)} not counted</span></div><div class="kpi"><div class="mute sm">Room nights tonight</div><div class="v num">${ETB(nights)}</div></div><div class="kpi"><div class="mute sm">Open bills</div><div class="v">${open.length}</div></div><div class="kpi"><div class="mute sm">Rooms occupied</div><div class="v">${S.rooms.filter(r=>r.st=='occ').length}/${S.rooms.length}</div></div><div class="kpi"><div class="mute sm">Tickets cooking or pouring</div><div class="v">${tix.length}</div></div><div class="kpi"><div class="mute sm">Awaiting cashier</div><div class="v">${S.bills.flatMap(b=>b.rounds).filter(r=>r.st=='pending').length}</div></div></div>
<div class="cols"><div class="card bars"><h3>By payment method</h3>${rows(bm,rev)}</div><div class="card bars"><h3>Bar and kitchen</h3>${rows({Bar:bar,Kitchen:rev-bar},rev)}<h3 style="margin-top:16px">By section</h3>${rows(bs,rev)}</div><div class="card"><h3>Latest activity</h3>${S.audit.slice(0,7).map(a=>`<div style="padding:8px 0;border-bottom:1px solid var(--line)"><div class="ln"><b class="sm">${esc(a.a)}</b><span class="mute sm num">${hm(a.at)}</span></div><span class="sm">${esc(a.d)}</span><div class="mute sm">${esc(sname(a.by))}${a.r?' · '+esc(a.r):''}</div></div>`).join('')}</div></div>`}
function approvalsV(){const l=S.bills.flatMap(b=>b.disc.filter(d=>d.st=='wait').map(d=>[b,d]));
return`<p class="mute" style="margin-top:0">Discounts above ${ETB(S.limit)} need your approval before they apply.</p><div class="cols">${l.map(([b,d])=>`<div class="card" data-k="da:${d.id}"><div class="ln"><h3>${esc(label(b))}</h3><b class="num">${d.kind=='pct'?d.val+'%':ETB(d.val)}</b></div><p class="mute sm">${esc(sname(d.by))} · reason: ${esc(d.reason)}</p><div class="row"><button class="btn" data-a="discNo" data-id="${b.id}|${d.id}">Decline</button><button class="btn pri sp" data-a="discOk" data-id="${b.id}|${d.id}">Approve</button></div></div>`).join('')||'<div class="empty">Nothing waiting for approval.</div>'}</div>`}
function menuV(){const cats=[...new Set(S.menu.map(x=>x.c))],f=S.mcat,q=norm(F('amq').trim()),l=S.menu.filter(x=>(f=='All'||(f=='Sold out'?!x.ok:x.c==f))&&(!q||norm(x.n+' '+x.c).includes(q))),out=S.menu.filter(x=>!x.ok).length;
return`<div class="fbar">${srch('amq','Search items')}${chips([['All','All',S.menu.length],...cats.map(c=>[c,c,S.menu.filter(x=>x.c==c).length]),...(out?[['Sold out','Sold out',out]]:[])],f,'mcat')}</div><div class="card scroll"><table class="stack"><thead><tr><th>Item</th><th>Category</th><th>Station</th><th>Price (ETB)</th><th>Status</th></tr></thead><tbody>${l.map(x=>`<tr data-k="mi:${x.id}"><td><b>${hlt(x.n,q)}</b>${x.d?`<div class="mute sm">${esc(x.d)}</div>`:''}</td><td>${esc(x.c)}</td><td>${ic(x.stn=='bar'?'glass':'pot','ic stn')} ${x.stn=='bar'?'Bar':'Kitchen'}</td><td><input id="pr-${x.id}" value="${x.p/100}" inputmode="numeric" style="max-width:110px" data-a2="price" data-id="${x.id}" aria-label="Price of ${esc(x.n)} in ETB"></td><td><button class="btn sm ${x.ok?'':'pri'}" data-a="togItem" data-id="${x.id}">${x.ok?'Mark sold out':'Sold out · restock'}</button></td></tr>`).join('')||`<tr><td colspan="5"><div class="empty" style="border:0">No items match.</div></td></tr>`}</tbody></table></div><p class="mute sm">New prices apply to rounds approved after the change. Press Enter or leave the field to save.</p>`}
function staffV(){return`<div class="card scroll"><table class="stack"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>${S.staff.map(s=>`<tr data-k="st:${s.id}"><td><b>${esc(s.n)}</b></td><td class="mute">${esc(s.e)}</td><td>${ROLE[s.r]}</td><td>${s.off?'<span class="badge b-n">Deactivated</span>':'<span class="badge b-ready">Active</span>'}</td><td class="r">${s.id==S.u?'':`<button class="btn sm" data-a="togStaff" data-id="${s.id}">${s.off?'Reactivate':'Deactivate'}</button> <button class="btn sm ghost" data-a="resetPw" data-id="${s.id}">Reset password</button>`}</td></tr>`).join('')}</tbody></table></div>`}
const AUG={Money:['Payment','Manual payment','Discount','Comp','Discount approved','Folio posting','Folio payment'],Orders:['Round rejected','Round cancelled','Sold out','Back on menu','Price change'],Rooms:['Check-in','Check-out','Out of order','Request confirmed','Request declined'],Staff:['Staff deactivated','Staff reactivated','Password reset']};
function auditV(){const f=S.auf,q=norm(F('auq').trim()),l=S.audit.filter(a=>(f=='All'||AUG[f]?.includes(a.a))&&(!q||norm(a.a+' '+a.d+' '+(a.r||'')+' '+sname(a.by)).includes(q)));
return`<div class="fbar">${srch('auq','Search actions, staff, details')}${chips([['All','All',S.audit.length],...Object.keys(AUG).map(k=>[k,k,S.audit.filter(a=>AUG[k].includes(a.a)).length])],f,'auf')}</div><div class="card scroll"><table class="stack"><thead><tr><th>Time</th><th>Staff</th><th>Action</th><th>Detail</th><th>Reason</th></tr></thead><tbody>${l.map(a=>`<tr><td class="num">${hm(a.at)}</td><td>${esc(sname(a.by))}</td><td><b>${hlt(a.a,q)}</b></td><td>${hlt(a.d,q)}</td><td class="mute">${a.r?hlt(a.r,q):'—'}</td></tr>`).join('')||`<tr><td colspan="5"><div class="empty" style="border:0">No entries match.</div></td></tr>`}</tbody></table></div><p class="mute sm">Entries can't be edited or deleted.</p>`}
/* ---------- modals ---------- */
function payM(){const b=billById(S.pay.bill),mo=money(b),p=S.pay,locked=mo.pays.length>0,sp=b.split;
const pi=Math.min(p.part,mo.parts.length-1),amt=mo.parts[pi],done=mo.partPaid[pi];
const parts=mo.parts.map((a,i)=>`<button class="part ${i==pi?'on':''} ${mo.partPaid[i]?'paid':''}" data-a="part" data-id="${i}"><span class="sp">${mo.parts.length>1?'Part '+(i+1):'Whole bill'}</span><b class="num">${ETB(a)}</b>${mo.partPaid[i]?'<span class="badge b-ready">Paid</span>':''}</button>`).join('');
const units=sp.mode=='item'?`<div style="margin-top:12px">${mo.units.map(u=>`<div class="unit"><span class="sp">${esc(M_(u.m).n)} <span class="mute num">${ETB(u.net)}</span></span><span class="chips">${[...Array(sp.n)].map((_,i)=>`<button class="${(sp.as[u.key]||0)==i?'on':''}" data-a="assign" data-id="${u.key}|${i}" ${locked?'disabled':''} aria-label="Part ${i+1}">${i+1}</button>`).join('')}</span></div>`).join('')}</div>`:'';
const meths=['Cash','Card','Telebirr','CBE Birr','M-Pesa','Room'];
let body='';
if(done)body='<div class="wait" style="background:var(--lag-s);color:var(--lag)"><b>This part is paid.</b></div>';
else if(p.wait&&S.dc)body=dcPanel();
else{const MI={Cash:'cash',Card:'card',Telebirr:'phone','CBE Birr':'phone','M-Pesa':'phone',Room:'room'};
body=`<div class="meth" role="radiogroup" aria-label="Payment method">${meths.map(x=>`<button role="radio" aria-checked="${p.m==x}" class="${p.m==x?'on':''}" data-a="meth" data-id="${x}">${ic(MI[x])}${x=='Room'?'Charge to room':x}</button>`).join('')}</div><div style="margin-top:14px;display:flex;flex-direction:column;gap:12px">${p.m!='Room'?`<div>${inp('ptip','Tip (ETB)','0','inputmode="decimal" data-live')}<div class="chipset" style="margin-top:8px">${[0,5,10,15].map(x=>`<button class="chip ${F('tipp')==String(x)?'on':''}" aria-pressed="${F('tipp')==String(x)}" data-a="tipP" data-id="${x}">${x?x+'%':'No tip'}${x?` <small>${ETB(Math.round(amt*x/10000)*100)}</small>`:''}</button>`).join('')}</div></div>`:''}`;
if(p.m=='Cash'){const t=Math.round(parseFloat(F('ptender'))*100),ch=t-amt-tipv();const due=amt+tipv(),ups=[...new Set([10000,50000,100000].map(u=>Math.ceil(due/u)*u))].filter(v=>v>due).slice(0,3);body+=inp('ptender','Cash received (ETB)',String(due/100),'inputmode="decimal" data-live')+`<div class="chipset">${[due,...ups].map((v,i)=>`<button class="chip ${F('ptender')==String(v/100)?'on':''}" data-a="fill" data-id="ptender|${v/100}">${i?ETB(v):'Exact · '+ETB(v)}</button>`).join('')}</div>`+(isNaN(t)?'':`<p class="badge ${ch<0?'b-bad':'b-ready'}">${ch<0?'Not enough: '+ETB(-ch)+' more':'Change due '+ETB(ch)}</p>`)}
if(p.m=='Card')body+=inp('pref','POS approval code','6 digits from the terminal slip','inputmode="numeric"');
if(isW(p.m))body+=inp('pphone',"Guest's phone",'09XX XXX XXX','inputmode="tel"')+(p.manual?inp('pref','Transaction reference','From the guest\'s SMS')+inp('preason','Why entered by hand','For example provider not reachable'):'');
if(p.m=='Room'){const occ=S.stays.filter(s=>s.st=='in');body+=`<label>Room<select id="proom">${occ.map(s=>`<option value="${s.id}" ${F('proom')==s.id?'selected':''}>Room ${s.room}</option>`).join('')}</select></label>`+inp('psur',"Guest's surname",'Must match the checked-in guest')}
body+=`<button class="btn pri" data-a="charge" ${p.m?'':'disabled'}>${isW(p.m)?(p.manual?'Record manual payment':'Send charge to phone'):p.m=='Room'?'Post to room folio':'Record payment'} · ${ETB(amt+(p.m=='Room'?0:tipv()))}</button>${isW(p.m)&&!p.manual?'<button class="btn sm ghost" data-a="manual">Provider down? Record by hand</button>':''}</div>`}
return`<div class="sheet${p.wait?' dc-on':''}"><div class="sheet-h"><h2 class="sp">Pay ${esc(label(b))}</h2><b class="num">${ETB(mo.due)} due</b><button class="btn ghost" data-a="close" aria-label="Close">${ic('x')}</button></div><div class="sheet-b"><div class="paygrid"><div>${seg([['whole','Whole',null,locked?'disabled':''],['even','Split evenly',null,locked?'disabled':''],['item','By item',null,locked?'disabled':'']],sp.mode,'split','','Split the bill')}${sp.mode!='whole'?`<div class="row" style="margin-top:10px"><span class="mute">Parts</span><span class="qty"><button data-a="parts" data-d="-1" ${locked?'disabled':''} aria-label="Fewer parts">−</button><b class="num" style="min-width:24px;text-align:center">${sp.n}</b><button data-a="parts" data-d="1" ${locked?'disabled':''} aria-label="More parts">+</button></span></div>`:''}<div style="display:flex;flex-direction:column;gap:8px;margin-top:12px">${parts}</div>${units}${locked?'<p class="mute sm">The split is fixed once a part is paid.</p>':''}</div><div><h3 style="margin-bottom:10px">${mo.parts.length>1?'Part '+(pi+1):'Whole bill'} · <span class="num">${ETB(amt)}</span></h3>${body}</div></div></div></div>`}
/* ---------- direct charge (mobile money) ----------
   Modelled on a gateway direct charge (for example Chapa's /v1/charges?type=telebirr):
   1. we create the charge with our reference, 2. the wallet sends a USSD push to the guest's phone,
   3. the guest enters their PIN there, 4. we verify with the gateway, and only then is the money recorded.
   The right-hand phone is the guest's side, simulated: type a PIN, or try the ways a charge fails. */
const WALLET={Telebirr:{ty:'telebirr',p:'TLB',pin:6,code:'*127#'},'CBE Birr':{ty:'cbebirr',p:'CBE',pin:4,code:'*847#'},'M-Pesa':{ty:'mpesa',p:'MP',pin:4,code:'*733#'}};
const isW=m=>!!WALLET[m];
const DCWAIT=90;
const DCFAIL={pin:'Wrong PIN three times. The wallet locked this charge.',low:'Not enough balance in the guest\'s wallet.',cancel:'The guest cancelled on their phone.',time:'No answer on the phone within 90 seconds.',net:'The gateway did not reach the wallet. Try again in a moment.'};
const phOk=v=>/^(\+?251|0)?[79]\d{8}$/.test(v.replace(/[\s-]/g,''));
const phFmt=v=>{const d=v.replace(/\D/g,'').replace(/^251/,'').replace(/^0/,'');return'0'+d.slice(0,3)+' '+d.slice(3,6)+' '+d.slice(6)};
function dcStart(o){const w=WALLET[o.m];S.dc={...o,ref:'FLM-'+rid('').slice(0,6),ph:phFmt(o.ph),st:'sent',pin:'',tries:0,at:now(),log:[[now(),`Charge ${o.m} ${ETB(o.amt)} created`]]};render();
const me_=S.dc;setTimeout(()=>{if(S.dc!==me_||me_.st!='sent')return;me_.st='push';me_.exp=Date.now()+DCWAIT*1000;me_.log.push([now(),`USSD prompt sent to ${me_.ph}`]);render()},900)}
function dcFail(k){const d=S.dc;if(!d)return;d.st='fail';d.why=k;d.log.push([now(),DCFAIL[k]]);audit('Charge failed',`${d.what}: ${ETB(d.amt)} by ${d.m} (${d.ref})`,DCFAIL[k]);render()}
function dcPanel(){const d=S.dc,w=WALLET[d.m],L=Math.max(0,Math.ceil(((d.exp||0)-Date.now())/1000));
const steps=[['sent','Charge created'],['push','Prompt on guest\'s phone'],['verify','Verifying with '+d.m],['ok','Paid']],at={sent:0,push:1,verify:2,ok:3,fail:-1}[d.st],failAt=d.st=='fail'?(d.why=='net'?1:2):-1;
const staff=`<div class="dc-st"><ol class="dc-steps">${steps.map(([k,t],i)=>`<li class="${i<at||d.st=='ok'?'done':i==at?'now':i==failAt?'bad':''}"><i></i>${t}${i==1&&d.st=='push'?` <span class="num dc-left" data-dc-left>${L}s</span>`:''}</li>`).join('')}</ol>
<dl class="dc-dl"><dt>Amount</dt><dd class="num">${ETB(d.amt)}</dd><dt>Wallet</dt><dd>${d.m} · ${esc(d.ph)}</dd><dt>Reference</dt><dd class="num">${d.ref}</dd>${d.tx?`<dt>${d.m} receipt</dt><dd class="num">${d.tx}</dd>`:''}</dl>
${d.st=='fail'?`<p class="dc-bad">${ic('x')}${DCFAIL[d.why]} Nothing was recorded.</p><div class="row"><button class="btn pri" data-a="dcAgain">Send again</button><button class="btn" data-a="dcDrop">Use another method</button></div>`
:d.st=='ok'?`<p class="dc-ok">${ic('check')}Verified. ${ETB(d.amt)} recorded.</p>`
:`<button class="btn sm ghost" data-a="dcCancel">Cancel charge</button>`}
<details class="dc-log"><summary>Gateway log</summary>${d.log.map(([t,x])=>`<div><span class="num mute">${new Date(t).toLocaleTimeString('en-GB')}</span> ${esc(x)}</div>`).join('')}</details></div>`;
const scr=d.st=='sent'?`<div class="ph-idle"><div class="spin" aria-hidden="true"></div>Connecting…</div>`
:d.st=='push'?`<div class="ph-ussd"><b>${d.m}</b><p>Pay <b class="num">${ETB(d.amt)}</b> to FLAMINGO LOUNGE &amp; INN.<br>Ref ${d.ref}</p>${d.tries?`<p class="ph-err">Wrong PIN. ${3-d.tries} ${3-d.tries==1?'try':'tries'} left.</p>`:''}<div class="ph-pin" aria-label="PIN, ${d.pin.length} of ${w.pin} digits">${[...Array(w.pin)].map((_,i)=>`<i class="${i<d.pin.length?'on':''}"></i>`).join('')}</div></div>
<div class="ph-keys">${[1,2,3,4,5,6,7,8,9,'⌫',0,'OK'].map(k=>`<button data-a="dcKey" data-id="${k}" ${k=='OK'&&d.pin.length<w.pin?'disabled':''}>${k}</button>`).join('')}</div>`
:d.st=='verify'?`<div class="ph-idle"><div class="spin" aria-hidden="true"></div>Processing…</div>`
:d.st=='ok'?`<div class="ph-sms"><b>${d.m}</b><p>You have paid ${ETB(d.amt)} to FLAMINGO LOUNGE &amp; INN. Transaction ${d.tx}. Thank you.</p></div>`
:`<div class="ph-sms bad"><b>${d.m}</b><p>${d.why=='low'?'Transaction failed: insufficient balance.':d.why=='pin'?'Too many wrong PIN attempts.':d.why=='cancel'?'Transaction cancelled.':d.why=='time'?'Session expired.':'Service temporarily unavailable.'}</p></div>`;
const demo=d.st=='push'?`<div class="ph-demo"><span class="mute sm">Try a failure</span><div class="chipset">${[['dcWrong','Wrong PIN'],['dcLow','Low balance'],['dcGuestNo','Guest cancels'],['dcTime','No answer']].map(([a,t])=>`<button class="chip" data-a="${a}">${t}</button>`).join('')}</div></div>`:d.st=='sent'?`<div class="ph-demo"><div class="chipset"><button class="chip" data-a="dcNet">Gateway down</button></div></div>`:'';
return`<div class="dc" data-k="dc:${d.ref}"><div>${staff}</div><div class="ph-wrap"><span class="mute sm ph-cap">Guest's phone · simulated</span><div class="ph"><div class="ph-bar"><span class="num">${hm(now())}</span><span>${esc(d.ph)}</span></div>${scr}</div>${demo}</div></div>`}
/* the countdown on the prompt ticks without redrawing the page */
setInterval(()=>{const d=S?.dc;if(!d||d.st!='push')return;const L=Math.ceil((d.exp-Date.now())/1000);if(L<=0)return dcFail('time');document.querySelectorAll('[data-dc-left]').forEach(e=>e.textContent=L+'s')},500);
/* what a verified charge pays for */
function dcDone(){const d=S.dc;
if(d.on=='bill'){S.pay.wait=false;record(d.m,d.tx+' · '+d.ref,false);S.dc=null;return}
if(d.on=='folio'){const st=S.stays.find(x=>x.id==d.id);st.folio.push({d:0,k:'pay',desc:`Payment, ${d.m} (${d.tx})`,amt:d.amt});audit('Folio payment',`Room ${st.room}: ${ETB(d.amt)} by ${d.m} (${d.tx})`);delete S.f.famt;S.dc=null;toast(`${ETB(d.amt)} paid by ${d.m}`);render();return}
if(d.on=='dep'){const q=S.requests.find(x=>x.id==d.id);if(!q){S.dc=null;return render()}const st=bookReq(q);st.folio.push({d:0,k:'pay',desc:`Deposit, ${d.m} (${d.tx})`,amt:d.amt});audit('Deposit',`${q.n}: ${ETB(d.amt)} by ${d.m} (${d.tx})`);S.dc=null;toast(`Deposit paid. Room ${st.room} booked for ${q.n}`);render()}}
const tipv=()=>{const v=Math.round(parseFloat(F('ptip'))*100);return isNaN(v)||v<0?0:v};
function discM(){const b=billById(S.bill),mo=money(b),k=F('dk','pct');
return`<div class="sheet narrow"><div class="sheet-h"><h2 class="sp">Discount · ${esc(label(b))}</h2><button class="btn ghost" data-a="close" aria-label="Close">${ic('x')}</button></div><div class="sheet-b" style="display:flex;flex-direction:column;gap:12px">${seg([['pct','Percent'],['amt','Amount'],['comp','Free item']],k,'dk','','Discount type')}
${k=='comp'?`<label>Item<select id="dunit">${mo.units.filter(u=>u.net).map(u=>`<option value="${u.key}">${esc(M_(u.m).n)} · ${ETB(u.p)}</option>`).join('')}</select></label>`:`<div>${inp('dval',k=='pct'?'Percent off':'Amount off (ETB)',k=='pct'?'10':'200','inputmode="decimal" data-live')}<div class="chipset" style="margin-top:8px">${(k=='pct'?[10,15,20,50]:[50,100,200,500]).map(x=>`<button class="chip ${F('dval')==String(x)?'on':''}" data-a="fill" data-id="dval|${x}">${k=='pct'?x+'%':x+' ETB'}</button>`).join('')}</div></div>`}${k!='comp'&&parseFloat(F('dval'))>0?(()=>{const w=k=='pct'?Math.round(mo.total*Math.min(100,parseFloat(F('dval')))/100):Math.round(parseFloat(F('dval'))*100);return`<p class="badge ${w>S.limit?'b-wait':'b-ready'}" style="margin:0;align-self:flex-start">${w>S.limit?'Needs admin approval · ':'Applies now · '}−${ETB(w)}</p>`})():''}
<div>${inp('dreason','Reason','For example birthday, regular guest')}<div class="chipset" style="margin-top:8px">${['Regular guest','Birthday','Service recovery','Staff meal'].map(x=>`<button class="chip ${F('dreason')==x?'on':''}" data-a="fill" data-id="dreason|${x}">${x}</button>`).join('')}</div></div><p class="mute sm" style="margin:0">Above ${ETB(S.limit)} the discount waits for admin approval.</p><button class="btn pri" data-a="applyDisc">Apply discount</button></div></div>`}
function stayM(){const s=S.stays.find(x=>x.id==S.modal.id),b=bal(s),rooms=s.st=='booked'?freeRooms(s.type,s.in,s.out):[];
const fol=s.folio.length?`<div class="scroll"><table><thead><tr><th>Day</th><th>Item</th><th class="r">Amount</th></tr></thead><tbody>${s.folio.map(x=>`<tr><td>${dayName(x.d)}</td><td>${esc(x.desc)}</td><td class="r num">${x.k=='pay'?'−':''}${ETB(x.amt)}</td></tr>`).join('')}<tr><td></td><td><b>Balance due</b></td><td class="r num"><b>${ETB(b)}</b></td></tr></tbody></table></div>`:'';
let act='';
if(s.st=='booked'){const all=S.rooms.filter(r=>r.type==s.type);act=`<h3>Check in</h3>${s.in>0?`<p class="mute">Arrives ${dayName(s.in)}.</p>`:`<label>Room<select id="ciroom">${all.map(r=>{const free=rooms.includes(r),ok=free&&r.st=='ready';return`<option value="${r.no}" ${ok?'':'disabled'} ${F('ciroom')==r.no?'selected':''}>${r.no} · ${ok?'ready':free?r.st=='ooo'?'out of order':'not ready ('+r.st+')':'booked'}</option>`}).join('')}</select></label>${inp('ciid','ID or passport number','Required')}<button class="btn pri" data-a="checkin" ${rooms.some(r=>r.st=='ready')?'':'disabled'}>Check in and post first night</button>${rooms.some(r=>r.st=='ready')?'':'<p class="mute sm">No ready room of this type yet. Housekeeping marks rooms ready.</p>'}`}`}
const fm=F('fm','Cash');
if(s.st=='in')act=S.dc?.on=='folio'&&S.dc.id==s.id?`<h3>${S.dc.m} charge</h3>${dcPanel()}`:`<h3>Take payment</h3>${chips(['Cash','Card','Telebirr','CBE Birr','M-Pesa'].map(x=>[x,x]),fm,'fmSet')}<div class="grid2">${inp('famt','Amount (ETB)',String(b/100),'inputmode="decimal"')}${isW(fm)?inp('fph',"Guest's phone",s.ph,'inputmode="tel"'):fm=='Card'?inp('fref','POS approval code','6 digits','inputmode="numeric"'):''}</div><button class="btn" data-a="folioPay" ${b>0?'':'disabled'}>${isW(fm)?'Send charge to phone':'Record payment'}</button><button class="btn pri" data-a="checkout" ${b>0?'disabled':''}>Check out</button>${b>0?`<p class="mute sm" style="margin:0">Check-out unlocks at a zero balance.</p>`:''}`;
return`<div class="sheet narrow${S.dc?.on=='folio'?' dc-on':''}"><div class="sheet-h"><div class="sp"><h2>${esc(s.g)}</h2><span class="mute sm">${RT[s.type][0]}${s.room?' · room '+s.room:''} · ${dayName(s.in)} to ${dayName(s.out)}</span></div>${bd(s.st=='in'?'seated':s.st=='out'?'completed':'booked').replace('Seated','In house')}<button class="btn ghost" data-a="close" aria-label="Close">${ic('x')}</button></div><div class="sheet-b" style="display:flex;flex-direction:column;gap:12px"><p style="margin:0" class="sm">Phone ${esc(s.ph)}${s.idn?` · ID ${esc(s.idn)}`:''}</p>${fol}${act}</div></div>`}
function oooM(){return`<div class="sheet narrow"><div class="sheet-h"><h2 class="sp">Room ${S.modal.id}: report a problem</h2><button class="btn ghost" data-a="close" aria-label="Close">${ic('x')}</button></div><div class="sheet-b" style="display:flex;flex-direction:column;gap:12px">${inp('oonote','What is wrong','For example shower leaking')}<p class="mute sm" style="margin:0">The room can't be sold or checked into until it's fixed.</p><button class="btn pri" data-a="ooo">Mark out of order</button></div></div>`}
/* ---------- guest ---------- */
const scene=(vb,par)=>`<svg viewBox="${vb}" preserveAspectRatio="${par} slice" aria-hidden="true"><defs><linearGradient id="sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE3A3"/><stop offset="1" stop-color="#FF8FAB"/></linearGradient><linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2BA89A"/><stop offset="1" stop-color="#0B5F58"/></linearGradient></defs><circle cx="1010" cy="250" r="150" fill="url(#sun)"/><path d="M0 306 Q300 280 600 300 T1200 290 V420 H0z" fill="#F57FA0" opacity=".55"/><rect y="336" width="1200" height="84" fill="url(#sea)"/><g stroke="#ffffff66" stroke-width="3" stroke-linecap="round"><path d="M60 362h70M260 384h90M560 372h60M760 392h80M980 370h70M1100 400h60M180 406h50"/></g><g fill="none" stroke="#0B5F58" stroke-width="4" stroke-linecap="round"><path d="M700 336q-6-60 8-110M714 336q4-50 22-90M726 336q-2-40-14-70"/><path d="M1150 336q-6-50 10-96M1162 336q6-40 24-70"/></g><g transform="translate(470 4)"><path d="M400 236 L400 352M412 236 L438 296 L404 300" stroke="#C42A55" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M394 352h20" stroke="#C42A55" stroke-width="6" stroke-linecap="round"/><path d="M470 180 C520 120 440 80 470 46 C482 30 508 32 512 50" stroke="#E8436E" stroke-width="20" fill="none" stroke-linecap="round"/><ellipse cx="410" cy="206" rx="86" ry="46" transform="rotate(-14 410 206)" fill="#E8436E"/><path d="M340 214 Q300 222 292 196 Q330 206 352 194z" fill="#C42A55"/><path d="M372 192 Q420 168 462 190 Q430 232 372 220z" fill="#C42A55"/><path d="M380 196 Q420 180 450 194" stroke="#FF9DB5" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="508" cy="48" r="17" fill="#E8436E"/><circle cx="512" cy="44" r="3" fill="#1C1317"/><path d="M522 46 q24 4 22 30 q-6-12-20-16z" fill="#FFE3EB"/><path d="M540 68 q4 8 4 8 q-8-4-10-6z" fill="#1C1317"/><ellipse cx="412" cy="356" rx="50" ry="6" fill="#0B5F58" opacity=".6"/></g></svg>`;
function guestV(){const t=tableOf(S.qr),called=S.calls.some(c=>c.t==t.id),cats=[...new Set(S.menu.map(x=>x.c))],k=F('gk','room'),q=F('gq').trim(),nq=norm(q),hits=S.menu.filter(x=>nq.split(/\s+/).every(t=>norm(x.n+' '+x.c+' '+x.d).includes(t))).length;
return`<div class="guest" data-k="guest" data-noexit data-fx="view"><header class="ghero">${scene("0 0 1200 420","xMaxYMax")}<nav class="gnav"><span class="word">Flamingo</span><span class="sp"></span><a href="#g-menu" data-a="gjump" data-id="g-menu">Menu</a><a href="#g-stay" data-a="gjump" data-id="g-stay">Stay</a><a href="#g-contact" data-a="gjump" data-id="g-contact">Contact</a><button class="btn sm" data-a="leaveGuest">Back to staff demo</button></nav><div class="gtitle"><h1>Cocktails, a lounge after dark, and rooms upstairs.</h1><p>Bar and lounge open daily 16:00 to 02:00. Eight rooms above the lagoon garden.</p></div></header>
<div class="band" style="padding-top:0"><div class="wrap"><div class="callbar"><div class="sp"><span class="sm" style="opacity:.8">You scanned the QR code on</span><h2>${t.n}</h2></div>${called?'<span class="badge b-ready" data-k="gcalled" data-fx="pop">A waiter is on the way</span>':`<button class="btn pri" data-a="guestCall" data-k="gcall">${ic('calls')}Call a waiter</button>`}</div></div></div>
<nav class="gchips" id="g-menu" aria-label="Menu categories"><div class="wrap">${srch('gq','Search','aria-label="Search the menu"')}${cats.map(c=>`<button class="chip ${!q&&S.gcat==c?'on':''}" data-a="gcat" data-id="${esc(c)}">${ic(CATIC[c])}${esc(c)}</button>`).join('')}</div></nav>
<section class="band"><div class="wrap"><div class="row" style="margin-bottom:20px;align-items:baseline"><h2 style="font-size:32px" class="sp">Menu</h2><span class="mute sm">${q?`${hits} dish${hits==1?'':'es'} match`:'Prices include VAT and service'}</span></div><div class="gmenu" data-k="gm:${q?'q':''}" data-noexit ${q?'data-nofx':''}>${cats.map(c=>{const l=S.menu.filter(x=>x.c==c&&(!q||nq.split(/\s+/).every(t=>norm(x.n+' '+x.c+' '+x.d).includes(t))));return l.length?`<div class="gcat" id="gc-${c.replace(/\W+/g,'')}" style="scroll-margin-top:72px"><h3 style="font-size:18px;margin-bottom:4px;color:var(--pink-d);display:flex;gap:8px;align-items:center">${ic(CATIC[c])}${esc(c)}</h3>${l.map(x=>`<div class="gitem ${x.ok?'':'out'}"><span><b style="font-weight:600">${hlt(x.n,q)}</b>${x.tag?` <span class="tag" style="font-size:11px;font-weight:600;color:var(--pink-d);background:var(--pink-s);border-radius:var(--r-sm);padding:1px 6px">${x.tag}</span>`:''}<p>${esc(x.d)}</p></span><b class="num">${x.ok?ETB(x.p):'Sold out today'}</b></div>`).join('')}</div>`:''}).join('')||`<div class="empty">No dishes match “${esc(q)}”. <button class="btn sm" data-a="fill" data-id="gq|">Clear search</button></div>`}</div></div></section>
<section class="band" id="g-stay" style="background:var(--pink-s)"><div class="wrap cols" style="align-items:start"><div><h2 style="font-size:32px">Stay or book the lounge</h2><p>Send a request and we call you back to confirm. Nothing is booked until we call.</p>${Object.entries(RT).map(([k2,[n,p,g]])=>`<div class="ln" style="padding:10px 0;border-bottom:1px solid var(--line)"><span><b>${n}</b><br><span class="mute sm">Up to ${g} guests</span></span><b class="num">${ETB(p)} / night</b></div>`).join('')}</div>
<form class="card" data-f="guestReq" style="display:flex;flex-direction:column;gap:12px"><div class="seg"><button type="button" class="${k=='room'?'on':''}" data-a="gk" data-id="room">Room</button><button type="button" class="${k=='lounge'?'on':''}" data-a="gk" data-id="lounge">Lounge table</button></div>${inp('gn','Your name','Full name')}${inp('gp','Phone','09XX XXX XXX','inputmode="tel"')}${k=='room'?`<label>Room type<select id="gt">${Object.entries(RT).map(([k2,[n]])=>`<option value="${k2}">${n}</option>`).join('')}</select></label><div class="grid2">${inp('gin','Nights from today','3','inputmode="numeric"')}${inp('gfrom','Arrive in how many days','7','inputmode="numeric"')}</div>`:`<div class="grid2">${inp('gtime','Time','21:00')}${inp('gg','Guests','6','inputmode="numeric"')}</div>`}<button class="btn pri">Send request</button></form></div></section>
<footer class="band foot" id="g-contact"><div class="wrap row" style="justify-content:space-between"><span class="word">Flamingo</span><span>Bole, Addis Ababa · 0116 555 012 · open 16:00 to 02:00</span></div><p class="sm" style="opacity:.85;margin:12px auto 0;max-width:1180px">Sample venue details for this demo.</p></footer></div>`}
function signinV(){return`<div class="signin" data-k="signin" data-noexit data-fx="view"><div class="scene">${scene("660 0 560 420","xMidYMax")}<span class="word">Flamingo</span></div><div style="padding:clamp(20px,5vw,56px);display:flex;flex-direction:column;gap:16px;justify-content:center"><h1 style="font-size:34px">Staff sign in</h1><p class="mute" style="margin:0">Demo: tap a person to sign in as them. The real system uses email and password, and each person has one role.</p><div class="staffgrid">${S.staff.map(s=>`<button data-a="signin" data-id="${s.id}" ${s.off?'disabled':''}><span class="av">${s.n.split(' ').map(x=>x[0]).join('')}</span><span><b>${esc(s.n)}</b><br><span class="mute sm">${ROLE[s.r]}${s.off?' · deactivated':''}</span></span></button>`).join('')}</div><button class="btn" data-a="asGuest">Open the guest view (table QR)</button></div></div>`}
/* ---------- shell ---------- */
function counts(){const pend=S.bills.flatMap(b=>b.rounds).filter(r=>r.st=='pending').length,tx=stn=>S.bills.filter(b=>b.open).flatMap(b=>b.rounds.flatMap(r=>r.tix)).filter(k=>k.stn==stn&&k.st=='preparing').length;
const r=me()?.r,at=r=='waiter'||r=='bartender'?attn():[],onTab=x=>x.a=='openBill'&&!!billById(x.id)?.tab;
return{orders:pend,kitchen:tx('kitchen'),bar:tx('bar'),bookings:S.requests.length,rooms:S.stays.filter(s=>s.st=='booked'&&s.in==0).length,hk:S.rooms.filter(r=>r.st=='dirty').length,approvals:S.bills.flatMap(b=>b.disc).filter(d=>d.st=='wait').length,floor:r=='waiter'?at.filter(x=>!onTab(x)).length:0,tabs:at.filter(onTab).length}}
const PH={waiter:'Tables, bills, menu…',bartender:'Tabs, tickets, menu…',cashier:'Tables, rounds, payments…',kitchen:'Tickets, dishes…',frontdesk:'Guests, rooms, bookings…',housekeeping:'Rooms…',admin:'Search anything…'};
/* role actions that are not a view: shown in the avatar menu and the search palette */
/* a waiter only takes orders: no tabs, payment or discounts */
const ROLEACT={cashier:[['dayclose','Close the day','Close every bill, count the drawer','dayClose']],frontdesk:[['plus','New lounge booking','Table, time and guests','newRes']]};
const homeOf=()=>{const u=me();return S.v=='order'?(u.r=='bartender'?'take':billById(S.bill)?.tab?'tabs':'take'):S.v};
/* the waiter's one screen: the order for the table they are assigned to */
/* the bartender works the lounge: tickets to pour sit above the menu, chased ones first, and their open tabs one tap away */
function barTop(b){const u=me(),P=[];S.bills.filter(x=>x.open).forEach(x=>x.rounds.forEach(r=>r.tix.forEach(k=>{if(k.stn=='bar'&&k.st=='preparing')P.push([x,k])})));
P.sort((a,c)=>(c[1].rush?1:0)-(a[1].rush?1:0)||a[1].at-c[1].at);
const wait=S.bills.filter(x=>x.open).flatMap(x=>x.rounds.flatMap(r=>r.tix)).filter(k=>k.stn=='bar'&&k.st=='ready').length;
const pq=([x,k])=>{const own=x.owner==u.id;return`<article class="pq${k.rush?' rush':''}" data-k="pq:${k.id}"><div class="ln"><b>${k.id}</b><span class="mute sm">${esc(label(x))} · <span class="num">${mins(k.at)} min</span></span></div>
<div class="pq-i">${k.items.map(i=>{const m=M_(i.m),sp=specOf(m);return`<span><b>${i.q}×</b> ${esc(m.n)}${sp?` <small>${esc(sp)}</small>`:''}</span>`}).join('')}</div>
${k.rush?`<span class="pq-w">${ic('calls')}${esc(first(x.owner))} wants it now</span>`:''}<button class="btn sm ${own?'pri':'ok'}" data-a="${own?'barServe':'ready'}" data-id="${k.id}">${ic('check')}${own?'Pour and serve':'Poured'}</button></article>`};
const other=b&&!b.counter;
return`<section class="bt" aria-label="Bar">${P.length?`<div class="bt-h"><b>To pour</b><span class="mute sm">${P.length}${wait?` · ${wait} waiting for pickup`:''}</span></div><div class="pqs" data-k="pqs" data-noexit>${P.map(pq).join('')}</div>`:`<div class="bt-h"><b>The rail is clear</b><span class="mute sm">${wait?wait+' waiting for pickup':'New tickets show here'}</span></div>`}${other?`<div class="bt-o"><span class="sp">Viewing ${esc(label(b))}</span><button class="btn sm" data-a="btab" data-id="">Back to the counter</button></div>`:''}</section>`}
function takeV(){const u=me();if(u.r=='bartender'){let b=billById(S.btab);if(!(b&&b.open&&b.owner==u.id))b=S.bills.find(x=>x.open&&x.counter&&x.owner==u.id);S.btab=S.bill=b?.id||null;S.tbl=null;return orderV()}
const t=Object.keys(S.asg).find(k=>S.asg[k]==u.id);if(!t)return'<div class="empty">No table is assigned to you yet. Ask the manager.</div>';
S.tbl=t;const b=openBill(t);S.bill=b&&b.owner==u.id?b.id:null;return orderV()}
const VIEWS={stock:stockV,take:takeV,order:orderV,tabs:tabsV,bar:()=>stationV('bar'),kitchen:()=>stationV('kitchen'),orders:ordersV,payments:paymentsV,rooms:roomsV,bookings:bookingsV,hk:hkV,dash:dashV,approvals:approvalsV,menu:menuV,staff:staffV,audit:auditV};
const vkey=()=>S.u+'|'+S.v+'|'+(S.v=='order'?S.bill||S.tbl:'');
function html(){
if(S.u=='guest')return guestV();
if(!S.u)return signinV();
const u=me();if(ALIAS[S.v])S.v=ALIAS[S.v];if(!VIEWS[S.v])S.v=NAV[u.r][0][0];if(u.r=='waiter')S.v='take';
const c=counts(),cur=homeOf(),ini=u.n.split(' ').map(x=>x[0]).join(''),fs=!!FOCUS[u.r];
const crumb=S.v=='order'?`<button data-a="back">${TITLE[cur]}</button><span class="sep" aria-hidden="true">›</span><h1>${esc(S.bill?label(billById(S.bill)):tableOf(S.tbl).n)}</h1>`:`<h1>${TITLE[S.v]}</h1>`;
const find=`${PALR[u.r]?`<button class="find" data-a="palOpen" aria-label="Search" aria-keyshortcuts="${MAC?'Meta':'Control'}+K /">${ic('search')}<span>${PH[u.r]}</span><kbd>${MAC?'⌘':'Ctrl'} K</kbd></button>`:''}${bellV()}<button class="who" data-a="pop" aria-haspopup="menu" aria-expanded="${!!S.pop}"><span class="av">${ini}</span><span><b>${esc(u.n)}</b><span>${ROLE[u.r]}</span></span></button>`;
const view=`<main class="main" id="main"><div class="view" data-k="v:${esc(vkey())}" data-noexit data-fx="view">${VIEWS[S.v]()}</div></main>`;
const over=`${S.pop?popV():''}${S.ibx?inboxV():''}${S.modal?`<div class="scrim" data-a="scrim" data-k="modal" data-fx="fade" role="dialog" aria-modal="true" aria-label="${({room:'Room',serve:'Choose a serve',review:'Review order',rnd:'Order details',pay:'Take payment',disc:'Discount',stay:'Guest stay',ooo:'Report a problem',keys:'Keyboard shortcuts',ord:'Order details',close:'Close the day',res:'New lounge booking'})[S.modal.k]}">${MODALS[S.modal.k]()}</div>`:''}${S.pal?palV():''}`;
/* focus shell: wordmark, the view switch (a breadcrumb while on a bill), search, person; the view takes the rest of the screen */
if(fs){const sw=S.v=='order'?`<nav class="crumb" aria-label="Breadcrumb">${crumb}</nav>`:NAV[u.r].length<2?'<span class="sp"></span>':S.v=='order'?`<nav class="crumb" aria-label="Breadcrumb">${crumb}</nav>`:`<nav class="vsw" aria-label="Views">${seg(NAV[u.r].map(([k,l],i)=>[k,`${ic(k)}<span>${l}</span>${c[k]?`<span class="vc" data-pulse aria-label="${c[k]} need attention">${c[k]}</span>`:''}`,null,`aria-keyshortcuts="${i+1}" aria-label="${l}" title="${l} · press ${i+1}"`]),cur,'go','','Views')}</nav>`;
return`<div class="app fs" data-k="app:fs" data-noexit data-fx="view"><header class="top"><span class="word">Flamingo</span>${sw}${find}</header>${view}</div>${over}`}
return`<div class="app" data-k="app" data-noexit data-fx="view"><header class="top"><span class="word">Flamingo</span><nav class="crumb" aria-label="Breadcrumb">${crumb}</nav>${find}</header>
<nav class="rail" data-pill aria-label="Main"><i class="pill" aria-hidden="true"></i>${NAV[u.r].map(([k,l],i)=>`<button class="nav ${cur==k?'on':''}" data-a="go" data-id="${k}" ${cur==k?'aria-current="page"':''} aria-keyshortcuts="${i+1}" title="${l} · press ${i+1}">${ic(k)}${l}${c[k]?`<span class="cnt" data-k="cnt:${k}" data-fx="pop" data-pulse>${c[k]}</span>`:''}</button>`).join('')}</nav>
${view}</div>${over}`}
/* ---------- notification center ----------
   Every new "needs you" item becomes an entry (kept as history) and a toast. A call always toasts; other items found at sign-in only go in the list.
   An entry whose work is done stays, marked done. */
const akey=x=>x.key||x.k+':'+x.id+(x.at?'@'+x.at:'');
function syncInbox(){const u=me();if(!u)return;S.inbox=S.inbox||[];S.seen=S.seen||{};const fresh=!S.seen[u.id],seen=new Set(S.seen[u.id]||[]);
for(const x of attn()){const k=akey(x);if(seen.has(k))continue;seen.add(k);
S.inbox.unshift({n:S.seq.i=(S.seq.i||0)+1,to:u.id,key:k,kind:x.k,t:x.t,s:x.k=='call'?'Asked for a waiter':x.s,a:x.a,id:x.id,at:x.at||now(),read:false});
if(x.k=='call'){toast(x.t+' is calling you',{k:'call',i:'calls',act:['Attend',()=>A.attend(x.id)]});if(navigator.userActivation?.hasBeenActive)navigator.vibrate?.([80,60,80])}
else if(x.k=='pick')toast(x.t+': '+x.s,{k:'info',i:'check',act:['Picked up',()=>A.serve(x.id)]})
else if(x.k=='rush'){toast(x.t+': '+x.s,{k:'call',i:'calls',act:[me().r=='bartender'?'Poured':'Ready',()=>A.ready(x.id)]});if(navigator.userActivation?.hasBeenActive)navigator.vibrate?.([80,60,80])}
else if(!fresh)toast(x.t+': '+x.s,{k:x.k=='bad'?'bad':'info',act:['Open',()=>A[x.a](x.id)]})}
S.seen[u.id]=[...seen]}
const unread=()=>(S.inbox||[]).filter(e=>e.to==S.u&&!e.read).length;
function bellV(){const n=unread();return`<button class="bell" data-a="ibx" aria-haspopup="dialog" aria-expanded="${!!S.ibx}" aria-label="Notifications${n?', '+n+' unread':''}">${ic('calls')}${n?`<span class="bell-n" data-k="bn" data-fx="pop" data-pulse>${n}</span>`:''}</button>`}
const KIC={call:'calls',bad:'x',wait:'approve',ready:'check',ok:'check',pick:'check',hold:'info',rush:'calls',tix:'glass',low:'info'};
const KLAB={call:'Calls',bad:'Sent back',wait:'To approve',ready:'Ready',ok:'Approved',pick:'Ready to pick up',hold:'On hold',rush:'Wanted now',tix:'New ticket',low:'Low stock'};
/* entries that are only news (approved, ready, paid) never go stale; the rest are live while their work is open */
function notify(to,kind,t,s,a,id){S.inbox=S.inbox||[];const n=S.seq.i=(S.seq.i||0)+1;S.inbox.unshift({n,to,key:'n:'+n,kind,t,s,a:a||null,id:id??null,at:now(),read:false,info:true})}
const ago=t=>{const m=mins(t);return m<1?'just now':m<60?m+' min ago':Math.floor(m/60)+' h ago'};
const NF=[['all','All'],['unread','Unread'],['call','Calls'],['order','Orders']];
function inboxV(){const all=S.inbox.filter(e=>e.to==S.u),live=new Set(attn().map(akey)),q=F('nq').trim(),nq=norm(q),f=S.nf||'all',un=all.filter(e=>!e.read).length;
const on=e=>!e.info&&live.has(e.key);
const L=all.filter(e=>(f=='all'||f=='unread'&&!e.read||f=='call'&&e.kind=='call'||f=='order'&&e.kind!='call')&&(!nq||nq.split(/\s+/).every(w=>norm(e.t+' '+e.s+' '+(KLAB[e.kind]||'')+' '+(e.kind=='call'?'calling attended':'')).includes(w))));
const row=e=>{const lv=on(e),stale=!e.info&&!lv,sub=lv||e.info?e.s:e.kind=='call'?'Attended':'Done · '+e.s;
return`<button class="ibx-i k-${e.kind}${e.read?'':' new'}${stale?' done':''}" data-k="ib:${e.n}" data-a="ibxGo" data-id="${e.n}"><span class="ibx-ic">${ic(stale?'check':KIC[e.kind]||'info')}</span><span class="sp"><b>${hlt(e.kind=='call'?e.t+' is calling':e.t,q)}</b><span class="ibx-s">${hlt(sub,q)}</span><span class="ibx-t">${ago(e.at)} · ${hm(e.at)}</span></span>${lv?`<span class="ibx-go">${e.kind=='call'?'Attend':'Open'}</span>`:''}${e.read?'':'<i class="ibx-dot" aria-label="Unread"></i>'}</button>`};
const now_=L.filter(on),past=L.filter(e=>!on(e));
const list=L.length?`${now_.length?`<h4 class="ibx-g">Needs you</h4>${now_.map(row).join('')}`:''}${past.length?`<h4 class="ibx-g">Earlier</h4>${past.map(row).join('')}`:''}`
:`<div class="ibx-empty">${ic(q?'search':'calls')}<b>${q?`Nothing matches “${esc(q)}”`:f=='unread'?'No unread notifications':'Nothing here yet'}</b>${q?'<button class="btn sm" data-a="nqClear">Clear search</button>':''}</div>`;
return`<div class="menu-pop ibx" role="dialog" aria-label="Notifications" data-k="ibx" data-fx="css"><div class="ibx-h"><h3>Notifications${un?` <small>${un} unread</small>`:''}</h3>${un?'<button class="btn sm ghost" data-a="ibxRead">Mark all read</button>':''}<button class="btn sm ghost ibx-x" data-a="ibx" aria-label="Close notifications">${ic('x')}</button></div>
${srch('nq','Search notifications','aria-label="Search notifications"')}${chips(NF.map(([k,l])=>[k,l,k=='all'?all.length:k=='unread'?un:all.filter(e=>k=='call'?e.kind=='call':e.kind!='call').length]),f,'nf')}
<div class="ibx-l" data-k="ibxl:${f}" data-noexit data-nofx>${list}</div></div>`}
function render(){
if(S.u&&S.u!='guest')syncInbox();
const root=$('#root'),vk=vkey(),same=render.v==vk,prev=render.n?rects(root):null;
const th=S.theme||'auto';if(th=='auto')delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=th;
const t=document.createElement('template');t.innerHTML=html();kids(root,t.content);
if(!same&&$('.main'))$('.main').scrollTop=0;
stackLabels();pills();keepSeg();if(prev&&!render.still)fx(root,prev);render.still=0;render.n=(render.n||0)+1;render.v=vk;
if(S.pal){const q=$('#pq');if(q&&document.activeElement!==q)q.focus();$('.pal-o.on')?.scrollIntoView({block:'nearest'})}
const mo=$('#root .scrim');if(mo&&!render.mo)mo.querySelector('[data-a="close"]')?.focus({preventScroll:true});else if(!mo&&render.mo&&LAST?.isConnected&&!S.pal)LAST.focus({preventScroll:true});render.mo=!!mo;
hlFlash()}
function popV(){const g={};S.staff.filter(s=>!s.off).forEach(s=>(g[s.r]=g[s.r]||[]).push(s));const th=S.theme||'auto';
const ra=ROLEACT[me().r];
return`<div class="menu-pop" role="menu" data-k="pop" data-fx="css">${ra?`<h3>${ROLE[me().r]}</h3>${ra.map(([i,t,s,a])=>`<button role="menuitem" data-a="${a}">${ic(i)}<span class="sp"><b>${t}</b><br><span class="mute sm">${s}</span></span></button>`).join('')}`:''}<h3>Appearance</h3><div style="padding:0 6px 6px">${seg([['auto','Auto'],['light',ic('sun')+' Light'],['dark',ic('moon')+' Dark']],th,'theme')}</div><h3>Switch person (demo)</h3>${Object.entries(g).map(([r,l])=>l.map(s=>`<button role="menuitem" data-a="signin" data-id="${s.id}" ${s.id==S.u?'aria-current="true"':''}><span class="av">${s.n.split(' ').map(x=>x[0]).join('')}</span><span class="sp"><b>${esc(s.n)}</b><br><span class="mute sm">${ROLE[r]}</span></span>${s.id==S.u?ic('check'):''}</button>`).join('')).join('')}<button role="menuitem" data-a="asGuest">${ic('lounge')}<span>Guest at ${tableOf(S.qr).n} (QR)</span></button><h3>Session</h3><button role="menuitem" data-a="keys">${ic('key')}<span class="sp">Keyboard shortcuts</span><kbd>?</kbd></button><button role="menuitem" data-a="signout">${ic('out')}Sign out</button><button role="menuitem" data-a="reset">${ic('reset')}Reset demo data</button></div>`}
/* ---------- search palette (Ctrl/Cmd K or /): everything this role may open, plus actions ---------- */
function palItems(){const u=me(),r=u.r,L=[],add=(g,i,t,s,a,id,kw='')=>L.push({g,i,t,s,a,id:String(id),kw});
const onO=S.v=='order'||S.v=='take',ob=onO?(S.bill?billById(S.bill):{owner:S.u}):null,inOrder=ob&&ob.owner==S.u,where=onO?(S.bill?label(billById(S.bill)):tableOf(S.tbl).n):'';
NAV[r].forEach(([k,l],i)=>add('Pages',k,TITLE[k],'Page · press '+(i+1),'go',k,l));
if(r=='waiter'||r=='bartender'){
S.bills.filter(b=>b.open&&b.owner==u.id&&(r!='waiter'||b.t)).forEach(b=>add(r=='waiter'?'Your table':'Your bills and tabs',b.tab?'tabs':'floor',label(b),b.id+' · '+ETB(money(b).due)+' due · '+tStatusB(b),'openBill',b.id,b.id+' '+(b.t||'')));
if(r=='waiter')S.tables.filter(t=>S.asg[t.id]==u.id).forEach(t=>{const[,st,b]=tStatus(t),as=S.asg[t.id];if(b&&b.owner==u.id)return;add('Tables','floor',t.n,t.id+' · '+st+(as&&as!=u.id?' · '+first(as)+"'s table":''),'table',t.id,t.id+' '+t.s)})}
if(r=='bartender'||r=='kitchen'){const stn=r=='kitchen'?'kitchen':'bar';S.bills.filter(b=>b.open).forEach(b=>b.rounds.forEach(rd=>rd.tix.filter(k=>k.stn==stn&&k.st!='served').forEach(k=>add('Tickets','ticket',k.id+' · '+label(b),k.items.map(i=>i.q+'× '+M_(i.m).n).join(', '),'goTicket',k.id,k.st))))}
S.menu.forEach(x=>{const icn=x.stn=='bar'?'glass':'pot';
if(inOrder)add('Add to '+where,icn,x.n,(x.ok?ETB(x.p):'Sold out')+' · '+x.c,'add',x.id,x.c+' '+x.d);
else if(r=='admin')add('Menu',icn,x.n,x.c+' · '+ETB(x.p)+(x.ok?'':' · sold out'),'findMenu',x.id,x.c);
else if((r=='kitchen'&&x.stn=='kitchen')||(r=='bartender'&&x.stn=='bar'))add('Menu',icn,x.n,x.ok?'Available · choose to mark sold out':'Sold out · choose to restock','togItem',x.id,x.c);
else if(r=='waiter')add('Menu',icn,x.n,(x.ok?ETB(x.p):'Sold out')+' · '+x.c,'peekItem',x.id,x.c+' '+x.d)});
if(r=='cashier'){const C=board(),PI={pend:'approve',prep:'ticket',ready:'check',pay:'payments',paid:'cash'};OCOL.forEach(([c,t])=>C[c].forEach(x=>add(c=='pend'?'Rounds to approve':'Orders',PI[c],label(x.b)+(x.n?' · round '+x.n:''),t+' · '+isum(x.items),'goRound',x.k,x.b.id+' '+sname(x.b.owner)+' '+x.tix.map(k=>k.id).join(' '))))}
if(r=='cashier'||r=='admin')S.payments.forEach(p=>add('Payments','payments',p.label+' · '+ETB(p.amt),hm(p.at)+' · '+p.m+(p.ref?' · '+p.ref:'')+' · '+first(p.by),'goPay',p.id,p.ref+' '+p.m));
if(r=='frontdesk'){S.stays.filter(s=>s.st!='cancelled').forEach(s=>add('Guests','user',s.g,(s.st=='in'?'In house':s.st=='out'?'Checked out':'Booked')+(s.room?' · room '+s.room:'')+' · '+dayName(s.in)+' to '+dayName(s.out),'stay',s.id,s.ph+' '+(s.room||'')+' '+s.idn));
S.rooms.forEach(rm=>add('Rooms','room','Room '+rm.no,RT[rm.type][0]+' · '+({occ:'occupied',dirty:'dirty',cleaning:'cleaning',ready:'ready',ooo:'out of order'})[rm.st],'room',rm.no,rm.no));
S.res.forEach(x=>add('Lounge bookings','lounge',x.n,hm(x.at)+' · '+tableOf(x.t).n+' · '+x.g+' guests','goRes',x.id,x.ph));
S.requests.forEach(q=>add('Requests','requests',q.n,(q.k=='room'?'Room request':'Lounge request')+' · '+q.ph,'goReq',q.id,q.ph))}
if(r=='housekeeping')S.rooms.forEach(rm=>add('Rooms','room','Room '+rm.no,RT[rm.type][0]+' · '+rm.st,'goRoom',rm.no,rm.no));
if(r=='admin')S.staff.forEach(s=>add('Staff','user',s.n,ROLE[s.r]+' · '+s.e+(s.off?' · deactivated':''),'goStaff',s.id,s.e+' '+s.r));
const dark=document.documentElement.dataset.theme=='dark'||(!document.documentElement.dataset.theme&&matchMedia('(prefers-color-scheme: dark)').matches);
add('Actions',dark?'sun':'moon',dark?'Switch to light mode':'Switch to dark mode','Appearance','theme',dark?'light':'dark','theme night day');
ROLEACT[r]?.forEach(([i,t,s,a])=>add('Actions',i,t,s,a,'',t));
add('Actions','key','Keyboard shortcuts','Press ? anywhere','keys','','help');
add('Actions','lounge','Open the guest view','What a guest sees after scanning the '+tableOf(S.qr).n+' QR code','asGuest','','qr public website');
add('Actions','reset','Reset demo data','Start the shift again','reset','');
S.staff.filter(s=>!s.off&&s.id!=S.u).forEach(s=>add('Switch person (demo)','user',s.n,ROLE[s.r],'signin',s.id,s.r+' '+ROLE[s.r]));
return L}
const tStatusB=b=>b.t?tStatus(tableOf(b.t))[1]:'tab';
function palResults(){const q=norm(F('pq').trim()),L=palItems();
if(!q){const rec=S.recent.map(x=>L.find(y=>y.a==x.a&&y.id==x.id)).filter(Boolean).map(x=>({...x,g:'Recent'}));return rec.concat(L.filter(x=>x.g=='Pages'||x.g=='Actions'&&x.a!='reset'))}
const toks=q.split(/\s+/),score=x=>{const t=norm(x.t),h=t+' '+norm(x.s)+' '+norm(x.kw)+' '+norm(x.g);let sc=0;for(const k of toks){if(!h.includes(k))return 0;sc+=t.startsWith(k)?6:(' '+t).includes(' '+k)?4:t.includes(k)?2:1}return sc+(t==q?8:0)};
const hit=L.map(x=>[x,score(x)]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1]),gs=new Map();
for(const[x]of hit){if(!gs.has(x.g))gs.set(x.g,[]);const a=gs.get(x.g);if(a.length<6)a.push(x)}return[...gs.values()].flat()}
function palV(){const res=palResults(),pi=Math.max(0,Math.min(S.pi,res.length-1)),q=F('pq');palV.res=res;let g='';
const rows=res.map((x,j)=>{const h=x.g!=g?`<div class="pal-g" role="presentation">${esc(x.g)}</div>`:'';g=x.g;return h+`<button class="pal-o ${j==pi?'on':''}" role="option" aria-selected="${j==pi}" id="po-${j}" data-a="palRun" data-id="${j}"><span class="pi">${ic(x.i)}</span><span class="sp"><b>${hlt(x.t,q)}</b><br><span class="sub">${hlt(x.s,q)}</span></span><span class="go">${x.a=='add'?'Add':'Open'} ↵</span></button>`}).join('');
return`<div class="pal-scrim" data-a="palScrim" data-k="pal" data-fx="fade"><div class="pal" role="dialog" aria-modal="true" aria-label="Search"><div class="pal-in">${ic('search')}<input id="pq" data-live autocomplete="off" spellcheck="false" placeholder="Search ${esc(PH[me().r].toLowerCase())}" value="${esc(q)}" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-activedescendant="po-${pi}"><button class="btn sm ghost" data-a="palClose">Close</button></div><div class="pal-r" id="pal-list" role="listbox">${rows||`<div class="empty" style="border:0">Nothing matches “${esc(q)}”.<br>Try a table like L2, a bill number, a guest, a room or a dish.</div>`}</div><div class="pal-f"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>Esc</kbd> close</span><span class="sp"></span><span>Tip: press <kbd>/</kbd> from anywhere</span></div></div></div>`}
function keysM(){const k=(a,b)=>`<span>${a}</span><span>${b}</span>`;return`<div class="sheet narrow"><div class="sheet-h"><h2 class="sp">Keyboard shortcuts</h2><button class="btn ghost" data-a="close" aria-label="Close">${ic('x')}</button></div><div class="sheet-b"><div class="keys">${(PALR[me().r]?k(`<kbd>${MAC?'⌘':'Ctrl'}</kbd> <kbd>K</kbd> or <kbd>/</kbd>`,'Search tables, bills, guests, rooms, dishes and actions'):'')+(NAV[me().r].length>1?k(`<kbd>1</kbd> to <kbd>${NAV[me().r].length}</kbd>`,FOCUS[me().r]?'Switch view: '+NAV[me().r].map(x=>x[1]).join(', '):'Jump to a page in the side bar'):'')+k('Start typing','On a bill: search the menu. <kbd>↵</kbd> adds the top match')+k('<kbd>Esc</kbd>','Close, clear the search, or go back from a bill')+k('<kbd>?</kbd>','This list')}</div></div></div>`}
const MODALS={room:roomM,serve:serveM,review:reviewM,rnd:rndM,pay:payM,disc:discM,stay:stayM,ooo:oooM,keys:keysM,ord:ordM,close:closeM,res:resM};
/* ---------- actions ---------- */
const go=v=>{if(v=='dayclose')return A.dayClose();v=ALIAS[v]||v;S.v=v;S.bill=null;S.pop=false;S.pal=false;S.err=null;S.rj=null;render()};
const findTix=id=>{for(const b of S.bills)for(const r of b.rounds)for(const k of r.tix)if(k.id==id)return[b,r,k]};
const findRound=id=>{for(const b of S.bills)for(const r of b.rounds)if(r.id==id)return[b,r]};
const A={
nop(){},go,sec:id=>{S.sec=id;render()},cat:id=>{S.cat=id;S.pg=0;delete S.f.mq;render()},pg:id=>{S.pg=+id;render();$('.main')?.scrollTo({top:0,behavior:RM.matches?'auto':'smooth'})},pane:id=>{S.pane=id;render()},
pop(){S.pop=!S.pop;S.ibx=false;render()},ibx(){S.ibx=!S.ibx;S.pop=false;if(!S.ibx){delete S.f.nq;S.nf='all'}render()},
ibxRead(){S.inbox.forEach(e=>{if(e.to==S.u)e.read=true});render()},
ibxGo(n){const e=S.inbox.find(x=>x.n==+n);if(!e)return;e.read=true;const go=e.info?e.a=='openBill'&&billById(e.id)?.open:attn().some(x=>akey(x)==e.key);if(go){S.ibx=false;A[e.a](e.id)}else render()},
nf(id){S.nf=id;render()},nqClear(){delete S.f.nq;render();$('#nq')?.focus()},
cats(){S.cat=null;S.pg=0;delete S.f.mq;render()},scrim(_,el,e){if(e.target===el){S.modal=null;render()}},close(){if(S.dc&&S.dc.on!='dep'&&!['ok','fail'].includes(S.dc.st)){S.dc.log.push([now(),'Cancelled by staff']);toast('Charge cancelled. Nothing was recorded.')}if(S.dc?.on!='dep')S.dc=null;S.modal=null;S.pay=null;S.err=null;render()},
signin(id){document.querySelectorAll('.toasts>*').forEach(t=>t.remove());S.u=id;S.ibx=false;S.v=NAV[me().r][0][0];S.bill=null;S.pop=false;S.pal=false;S.modal=null;S.err=null;S.rj=null;S.f={};render();toast('Signed in as '+me().n,{k:'info'})},
signout(){S.u=null;S.pop=false;render()},asGuest(){S.u='guest';S.pop=false;render();document.querySelector('.guest').scrollTop=0},leaveGuest(){S.u='W1';S.v='take';render()},
reset(){seed();render();toast('Demo data reset')},
dismiss(id){S.notes=S.notes.filter(n=>n.id!=id);render()},
table(id){const t=tableOf(id),as=S.asg[id];if(me().r=='waiter'&&as!=S.u)return err(t.n+' is not one of your tables');if(me().r=='waiter')return A.attend(id);if(as&&as!=S.u)return err(t.n+' belongs to '+sname(as));S.calls=S.calls.filter(c=>c.t!=id);const b=openBill(id);S.bill=b?b.id:null;S.tbl=id;S.v='order';S.pane='menu';render()},
openBill(id){const b=billById(id);if(!b||!b.open)return err('That bill is closed');if(b.owner!=S.u)return err(label(b)+' belongs to '+sname(b.owner));S.bill=id;S.tbl=b.t;if(me().r=='bartender')S.btab=id;S.v=me().r=='waiter'||me().r=='bartender'?'take':'order';S.pane=b.rounds.some(r=>r.st!='draft')?'check':'menu';render()},
/* answering a guest call: the call clears and the waiter is on their table's order */
attend(t){const had=S.calls.some(c=>c.t==t);S.calls=S.calls.filter(c=>c.t!=t);(S.inbox||[]).forEach(e=>{if(e.to==S.u&&e.kind=='call'&&e.id==t)e.read=true});
if(me().r=='waiter'){S.v='take';S.ibx=false;S.pop=false;S.pal=false}render();if(had)toast('On your way to '+tableOf(t).n,{k:'info',i:'calls'})},
add(id){const it=M_(+id);if(!it.ok)return err(it.n+' is sold out');let b=S.bill?billById(S.bill):null;
if(!b&&me().r=='bartender'){b={id:'F-'+(++S.seq.b),open:true,disc:[],split:{mode:'whole',n:2,as:{}},guests:0,tab:'Bar counter',counter:true,owner:S.u,opened:now(),rounds:[]};S.bills.push(b);S.bill=S.btab=b.id}
if(!b){b={id:'F-'+(++S.seq.b),open:true,disc:[],split:{mode:'whole',n:2,as:{}},guests:0,t:S.tbl,owner:S.u,opened:now(),rounds:[]};S.bills.push(b);S.bill=b.id}
if(b.owner!=S.u)return err('Only '+sname(b.owner)+' can add to this bill');
let r=b.rounds.find(x=>x.st=='draft');if(!r){r={id:'r'+(++S.seq.r),items:[],st:'draft',tix:[]};b.rounds.push(r)}
const i=r.items.find(x=>x.m==it.id);i?i.q++:r.items.push({m:it.id,q:1});render()},
qty(id,el){const b=billById(S.bill),r=b.rounds.find(x=>x.st=='draft'),i=r.items.find(x=>x.m==+id);i.q+=+el.dataset.d;if(i.q<1)r.items=r.items.filter(x=>x!==i);if(!r.items.length){b.rounds=b.rounds.filter(x=>x!==r);if(S.modal?.k=='review')S.modal=null}render()},
lineDel(id){const b=billById(S.bill),r=b.rounds.find(x=>x.st=='draft'),it=r.items.find(x=>x.m==+id);if(!it)return;snap();r.items=r.items.filter(x=>x!==it);if(!r.items.length){b.rounds=b.rounds.filter(x=>x!==r);S.modal=null}render();toast(M_(+id).n+' removed',{undo:true})},
review(){S.modal={k:'review'};render()},
kbFold(id){S.kbc=S.kbc||{};S.kbc[id]=!S.kbc[id];render()},
/* move a bar or kitchen ticket to a state: queued, cooking, on hold, ready, picked up */
kmove(v){const[id,to]=v.split('|'),f=findTix(id);if(!f)return;const[b,,k]=f,from=kph(k);if(from==to)return;
if(to=='ready'){if(k.st=='served'){snap();k.st='ready';k.readyAt=now();delete k.servedAt;render();return toast(id+' back at the pass',{undo:true})}delete k.ph;delete k.hold;return A.ready(id)}
if(to=='served'){if(k.st=='ready')return A.serve(id);snap();pour(k);delete k.ph;delete k.hold;k.st='served';k.readyAt=k.readyAt||now();k.servedAt=now();render();return toast(id+' picked up',{undo:true})}
snap();let msg;
if(k.st=='served'){k.remake=(k.remake||0)+1;k.poured=false;delete k.servedAt;audit('Remake',id+' · '+tixTxt(k));msg=id+' is a remake'}
else if(k.st=='ready'){delete k.readyAt;msg=id+' called back from the pass'}
k.st='preparing';k.ph=to=='new'?undefined:to;
if(to=='cook')k.fired=now();
if(to=='hold'){k.hold=k.hold||'On hold';k.heldAt=now()}else delete k.hold;
render();toast(msg||(to=='cook'?id+(k.stn=='bar'?' pouring':' cooking'):to=='hold'?id+' on hold':id+' back in the queue'),{undo:true})},
holdWhy(v){const[id,w]=v.split('|'),f=findTix(id);if(!f)return;f[2].hold=w;render()},
serveP(g){S.modal={k:'serve',g};render()},
tixOpen(id){const f=findTix(id);if(!f)return;S.modal={k:'rnd',id:f[1].id};render()},
rush(id){const f=findTix(id);if(!f||f[2].st!='preparing')return;f[2].rush=now();render();toast((f[2].stn=='bar'?'Bar':'Kitchen')+' told · '+id+' wanted now',{k:'info',i:'calls'})},
goTix(id){S.modal=null;S.ibx=false;go(me().r=='kitchen'?'kitchen':S.v=='take'?'take':'bar')},
goStock(id){S.skf='all';S.f.sq=STK(id)?.n||'';go('stock')},
skf(id){S.skf=id;render()},
btab(id){S.btab=id||null;S.pane='menu';render()},
recv(id){if(me().r!='admin')return err('Only the admin receives stock');snap();const s=STK(id),n=s.case;s.full+=n;S.menu.forEach(x=>{if(x.out86&&leftOf(x)>0){x.ok=true;delete x.out86}});const rl=s.case>1?pl(1,s.cu)+' of '+s.case:'1 '+s.unit;audit('Stock received',s.n+' +'+rl);render();toast(s.n+' +'+rl+' received',{undo:true})},
waste(id){snap();const s=STK(id),ml=s.std;draw(id,ml);S.pours.push({at:now(),sid:id,ml:pourMl(s,ml),by:S.u,waste:true});audit('Waste',s.n+' '+amt(ml,s)+' spilled, spoiled or returned');render();toast('Logged '+amt(ml,s)+' of '+s.n+' as waste',{undo:true})},rndOpen(id){S.modal={k:'rnd',id};render()},rf(id){S.rf=id;render()},rqClear(){delete S.f.rq;S.rf='all';render()},
send(){snap();const b=billById(S.bill),r=b.rounds.find(x=>x.st=='draft');r.st='pending';r.at=r.sent=now();if(S.modal?.k=='review')S.modal=null;else S.pane='check';render();toast(me().r=='waiter'?'Order sent':'Sent to the cashier for approval',{undo:true})},
cancelRound(id){const f=findRound(id);if(!f)return;const[b,r]=f;if(!CANX.has(r.st))return err('The bar or kitchen already has this round');if(b.owner!=S.u)return err('Only '+sname(b.owner)+' can cancel this');
snap();const dr=r.st=='draft';b.rounds=b.rounds.filter(x=>x!==r);if(!dr)audit('Round cancelled',label(b));
/* a table bill with nothing left on it goes away; the next item opens a new one */
if(b.t&&!b.rounds.length&&!b.disc.length&&!S.payments.some(p=>p.bill==b.id)){S.bills=S.bills.filter(x=>x!==b);if(S.bill==b.id)S.bill=null}
if(S.rj==id)S.rj=null;if(dr&&S.modal?.k=='review'||S.modal?.k=='rnd')S.modal=null;render();toast(dr?'Order cleared':'Round cancelled · '+label(b),{undo:true})},
editRound(id){const[,r]=findRound(id);r.st='draft';r.why=null;S.pane='menu';if(S.modal?.k=='rnd')S.modal=null;render()},
serve(id){snap();const k=findTix(id)[2];k.st='served';k.servedAt=now();render();toast(id+' served',{undo:true})},
approve(id){const[b,r]=findRound(id);if(r.st!='pending')return err('This round was already handled');snap();S.rj=null;r.st='approved';r.at=r.ap=now();
['bar','kitchen'].forEach(stn=>{const its=r.items.filter(i=>M_(i.m).stn==stn);if(its.length)r.tix.push({id:(stn=='bar'?'B-':'K-')+(stn=='bar'?++S.seq.B:++S.seq.K),stn,st:'preparing',at:now(),items:its.map(i=>({...i}))})});
notify(b.owner,'ok',label(b),'Round '+(b.rounds.indexOf(r)+1)+' approved · '+r.tix.map(k=>k.id).join(' and ')+' to '+r.tix.map(k=>k.stn).join(' and '),'openBill',b.id);
render();toast(r.tix.map(k=>k.id).join(' and ')+' sent to '+r.tix.map(k=>k.stn).join(' and '),{undo:true})},
ready(id){snap();const[b,,k]=findTix(id);k.st='ready';k.readyAt=now();pour(k);if(S.staff.find(x=>x.id==b.owner)?.r!='waiter'&&b.owner!=S.u)notify(b.owner,'ready',label(b),k.id+' ready · '+k.items.map(i=>i.q+'× '+M_(i.m).n).join(', '),'openBill',b.id);render();toast(k.id+' ready · '+first(b.owner)+' notified',{undo:true})},
barServe(id){snap();const k=findTix(id)[2];pour(k);k.st='served';k.servedAt=now();render();toast(id+' served at the counter',{undo:true})},
togItem(id){snap();const x=M_(+id);x.ok=!x.ok;audit(x.ok?'Back on menu':'Sold out',x.n+(x.ok?' available again':' marked sold out'));render();toast(x.n+(x.ok?' is back on the menu':' marked sold out everywhere'),{undo:true})},
discount(){S.modal={k:'disc'};S.f.dk='pct';render()},dk(id){S.f.dk=id;render()},
applyDisc(){const b=billById(S.bill),k=F('dk','pct'),reason=F('dreason').trim(),mo=money(b);if(!reason)return err('A reason is required','dreason');
let d={id:rid('D'),kind:k,by:S.u,reason};
if(k=='comp'){d.key=F('dunit')||mo.units.find(u=>u.net)?.key;d.val=mo.units.find(u=>u.key==d.key)?.p||0}else{const v=parseFloat(F('dval'));if(!(v>0))return err('Enter an amount','dval');d.val=k=='pct'?Math.min(100,v):Math.round(v*100)}
const worth=k=='pct'?Math.round((mo.total)*d.val/100):d.val;d.st=worth>S.limit?'wait':'ok';b.disc.push(d);audit(k=='comp'?'Comp':'Discount',label(b)+': '+(k=='pct'?d.val+'%':ETB(worth)),reason);
S.modal=null;['dval','dreason'].forEach(x=>delete S.f[x]);toast(d.st=='wait'?'Over the limit: sent to admin for approval':'Discount applied');render()},
discOk(id){snap();const[bid,did]=id.split('|'),d=billById(bid).disc.find(x=>x.id==did);d.st='ok';audit('Discount approved',label(billById(bid)),d.reason);render();toast('Discount approved',{undo:true})},
discNo(id){snap();const[bid,did]=id.split('|'),b=billById(bid);b.disc=b.disc.filter(x=>x.id!=did);S.notes.unshift({id:S.seq.n++,to:b.owner,k:'bad',t:label(b),msg:'Discount declined by admin',bill:b.id});render();toast('Discount declined · '+first(b.owner)+' told',{undo:true})},
pay(){S.pay={bill:S.bill,part:0,m:'Cash',wait:false,manual:false};['ptip','tipp','ptender','pref','pphone','psur','preason'].forEach(x=>delete S.f[x]);S.err=null;S.modal={k:'pay'};render()},
split(id){const b=billById(S.pay.bill);b.split.mode=id;S.pay.part=0;render()},
parts(_,el){const b=billById(S.pay.bill);b.split.n=Math.max(2,Math.min(b.split.mode=='item'?4:20,b.split.n+ +el.dataset.d));S.pay.part=0;render()},
assign(id){const[k,i]=id.split('|');billById(S.pay.bill).split.as[k]=+i;render()},
part(id){S.pay.part=+id;S.pay.wait=false;render()},meth(id){S.pay.m=id;S.pay.manual=false;render()},manual(){S.pay.manual=true;render()},
cancelCharge(){A.dcCancel()},
dcKey(k){const d=S.dc,w=WALLET[d.m];if(d.st!='push')return;if(k=='⌫'){d.pin=d.pin.slice(0,-1);return render()}
if(k!='OK'){if(d.pin.length<w.pin)d.pin+=k;return render()}
if(d.pin.length<w.pin)return;d.st='verify';d.log.push([now(),'Guest entered PIN']);render();
const me_=d;setTimeout(()=>{if(S.dc!==me_)return;me_.st='ok';me_.tx=WALLET[me_.m].p+rid('').slice(0,8);me_.log.push([now(),`Verified: ${me_.m} transaction ${me_.tx}`]);render();setTimeout(()=>{if(S.dc===me_)dcDone()},1100)},1200)},
dcWrong(){const d=S.dc;d.tries++;d.pin='';d.log.push([now(),'Wrong PIN entered']);if(d.tries>=3)return dcFail('pin');render()},
dcLow(){dcFail('low')},dcGuestNo(){dcFail('cancel')},dcNet(){dcFail('net')},dcTime(){S.dc.exp=Date.now()+3000;render()},
dcAgain(){const{m,ph,amt,on,id,what}=S.dc;dcStart({m,ph,amt,on,id,what})},
dcDrop(){if(S.dc?.on=='bill')S.pay.wait=false;S.dc=null;render()},
dcCancel(){const d=S.dc;if(!d)return;d.log.push([now(),'Cancelled by staff']);audit('Charge cancelled',`${d.what}: ${ETB(d.amt)} (${d.ref})`);if(d.on=='bill')S.pay.wait=false;S.dc=null;toast('Charge cancelled. Nothing was recorded.');render()},
fmSet(m){S.f.fm=m;render()},
depReq(id){const q=S.requests.find(x=>x.id==id);dcStart({m:F('dm-'+id,'Telebirr'),ph:q.ph,amt:RT[q.type][1],on:'dep',id,what:'Deposit '+q.n})},dmSet(v){const[id,m]=v.split('|');S.f['dm-'+id]=m;render()},
charge(){const b=billById(S.pay.bill),mo=money(b),amt=mo.parts[S.pay.part],m=S.pay.m;
if(m=='Cash'){const t=Math.round(parseFloat(F('ptender'))*100);if(!isNaN(t)&&t<amt+tipv())return err('Cash received is less than the amount','ptender');return record('Cash','')}
if(m=='Card'){const r=F('pref').trim();if(!/^\d{6}$/.test(r))return err('Enter the 6-digit approval code from the POS slip','pref');return record('Card','POS '+r)}
if(m=='Room'){const s=S.stays.find(x=>x.id==(F('proom')||S.stays.find(y=>y.st=='in').id));if(F('psur').trim().toLowerCase()!=s.sur.toLowerCase())return err('Surname does not match the guest in room '+s.room+'. Nothing posted.','psur');
s.folio.push({d:0,k:'charge',desc:label(b)+' bill '+b.id,amt});audit('Folio posting','Room '+s.room+': '+label(b)+' '+ETB(amt));return record('Room '+s.room,'Folio')}
if(!phOk(F('pphone')))return err('Enter the guest\'s phone, for example 0911 555 014','pphone');
if(S.pay.manual){const r=F('pref').trim(),why=F('preason').trim();if(!r||!why)return err('Manual payments need a reference and a reason',F('pref').trim()?'preason':'pref');return record(m,r,true,why)}
S.pay.wait=true;dcStart({m,ph:F('pphone'),amt:amt+tipv(),on:'bill',id:b.id,what:label(b)})},
closeDay(){const open=S.bills.filter(b=>b.open);if(open.length)return err(open.length+' bills and tabs are still open');const c=parseFloat(F('counted'));if(isNaN(c))return err('Enter the counted cash','counted');S.modal=null;render();toast('Day closed');},
stay(id){S.modal={k:'stay',id};render()},
rmDay(d){S.rmDay=+d;render()},rmf(k){S.rmf=S.rmf==k?'all':k;render()},roomOpen(no){S.modal={k:'room',id:no};S.err=null;render()},wk(n){S.f.wk=n;render()},
stayAt(v){const[id,no]=v.split('|');S.f.ciroom=no;S.modal={k:'stay',id};render();setTimeout(()=>$('#ciid')?.focus(),30)},
assign(v){const[id,no]=v.split('|'),s=S.stays.find(x=>x.id==id);if(clash(no,s.in,s.out,s))return err('Room '+no+' is taken on some of those nights');snap();s.room=no;S.modal=null;render();toast(s.g+' put in room '+no,{undo:true})},
/* a walk-in checks in now; on a later night the same form saves a booking */
walkIn(no){const d=S.rmDay||0,r=S.rooms.find(x=>x.no==no),n=F('wn').trim(),idn=F('wid').trim(),k=+(F('wk')||1);
if(!n)return err('Enter the guest name','wn');if(d==0&&!idn)return err('Record the guest\'s ID or passport number','wid');
if(clash(no,d,d+k))return err('Room '+no+' is booked on some of those nights. Choose fewer nights');
snap();const st={id:rid('S'),g:n,sur:n.split(' ').pop(),ph:F('wp').trim()||'No phone',type:r.type,room:no,in:d,out:d+k,st:d==0?'in':'booked',folio:d==0?[nightLine(r.type,0)]:[]};if(d==0){st.idn=idn;r.st='occ'}S.stays.push(st);
audit(d==0?'Check-in':'Booking',n+' · room '+no+' · '+pl(k,'night'));['wn','wp','wid','wk'].forEach(x=>delete S.f[x]);S.modal=null;render();toast(d==0?n+' checked in to room '+no:'Room '+no+' booked for '+n+' from '+dayName(d),{undo:true})},
checkin(){const s=S.stays.find(x=>x.id==S.modal.id),no=F('ciroom')||freeRooms(s.type,s.in,s.out).find(r=>r.st=='ready')?.no,r=S.rooms.find(x=>x.no==no);
if(!r||r.st!='ready')return err('Room is not ready');if(!F('ciid').trim())return err('Record the guest\'s ID or passport number','ciid');
s.room=no;s.st='in';s.idn=F('ciid').trim();r.st='occ';s.folio.push({d:0,k:'night',desc:'Night, '+RT[s.type][0],amt:RT[s.type][1]});audit('Check-in',s.g+' to room '+no);delete S.f.ciid;delete S.f.ciroom;toast(s.g+' checked in to room '+no);render()},
folioPay(){const s=S.stays.find(x=>x.id==S.modal.id),a=Math.round(parseFloat(F('famt',String(bal(s)/100)))*100),m=F('fm','Cash');if(!(a>0))return err('Enter an amount','famt');if(a>bal(s))return err('That is more than the balance of '+ETB(bal(s)),'famt');
if(isW(m)){const ph=F('fph',s.ph);if(!phOk(ph))return err('Enter the guest\'s phone, for example 0911 555 014','fph');return dcStart({m,ph,amt:a,on:'folio',id:s.id,what:'Room '+s.room})}
if(m=='Card'&&!/^\d{6}$/.test(F('fref').trim()))return err('Enter the 6-digit approval code from the POS slip','fref');
s.folio.push({d:0,k:'pay',desc:'Payment, '+m+(m=='Card'?' (POS '+F('fref').trim()+')':''),amt:a});delete S.f.fref;audit('Folio payment','Room '+s.room+': '+ETB(a)+' by '+m);delete S.f.famt;render()},
checkout(){const s=S.stays.find(x=>x.id==S.modal.id);if(bal(s)>0)return err('Balance must be zero');snap();s.st='out';S.rooms.find(r=>r.no==s.room).st='dirty';audit('Check-out',s.g+' from room '+s.room);S.modal=null;render();toast('Checked out. Room '+s.room+' sent to housekeeping.',{undo:true})},
clean(no){snap();S.rooms.find(r=>r.no==no).st='cleaning';render();toast('Cleaning room '+no,{undo:true})},readyRoom(no){snap();S.rooms.find(r=>r.no==no).st='ready';render();toast('Room '+no+' is ready for check-in',{undo:true})},
fixed(no){snap();const r=S.rooms.find(x=>x.no==no);r.st='dirty';r.note='';render();toast('Room '+no+' back in service, needs cleaning',{undo:true})},
oooForm(no){S.modal={k:'ooo',id:no};render()},ooo(){const r=S.rooms.find(x=>x.no==S.modal.id),n=F('oonote').trim();if(!n)return err('Describe the problem','oonote');r.st='ooo';r.note=n;audit('Out of order','Room '+r.no,n);delete S.f.oonote;S.modal=null;render()},
confirmReq(id){snap();const q=S.requests.find(x=>x.id==id);if(q.k=='room'){const st=bookReq(q);toast('Booked room '+st.room+' for '+q.n,{undo:true})}else{toast('Lounge booking saved for '+q.n,{undo:true});S.requests=S.requests.filter(x=>x!==q);audit('Request confirmed',q.n)}
render()},
declineReq(id){const r=F('dr-'+id).trim();if(!r)return err('Add a reason before declining','dr-'+id);snap();S.requests=S.requests.filter(x=>x.id!=id);audit('Request declined',id,r);render();toast('Request declined',{undo:true})},
seat(id){const r=S.res.find(x=>x.id==id);if(openBill(r.t))return err(tableOf(r.t).n+' is still occupied');snap();r.st='seated';S.bills.push({id:'F-'+(++S.seq.b),open:true,disc:[],split:{mode:'whole',n:2,as:{}},guests:r.g,t:r.t,owner:S.asg[r.t]||'W1',opened:now(),rounds:[],res:r.id});render();toast(r.n+' seated at '+tableOf(r.t).n,{undo:true})},
noshow(id){snap();S.res.find(x=>x.id==id).st='noshow';render();toast('Marked as no-show',{undo:true})},
cancelRes(id){snap();S.res.find(x=>x.id==id).st='cancelled';render();toast('Booking cancelled',{undo:true})},
rebook(id){snap();S.res.find(x=>x.id==id).st='booked';render();toast('Back on tonight\'s list',{undo:true})},
togStaff(id){snap();const s=S.staff.find(x=>x.id==id);s.off=!s.off;if(s.off)for(const t in S.asg)if(S.asg[t]==id)delete S.asg[t];audit(s.off?'Staff deactivated':'Staff reactivated',s.n);render();toast(s.off?s.n+' signed out everywhere':s.n+' can sign in again',{undo:true})},
resetPw(id){audit('Password reset',sname(id));toast('Temporary password set. '+first(id)+' must change it at next sign-in.')},
guestCall(){S.calls.push({t:S.qr,at:now()});render();toast('A waiter is on the way')},
rjOpen(id){S.rj=id;render();document.getElementById('rn-'+id)?.focus({preventScroll:true})},rjCancel(){S.rj=null;S.err=null;render()},
rejectWhy(id){const[rid_,why0]=id.split('|'),[b,r]=findRound(rid_),why=why0||F('rn-'+rid_).trim();if(!why)return err('Choose a reason or write one','rn-'+rid_);if(r.st!='pending')return err('This round was already handled');
snap();r.st='rejected';r.why=why;S.rj=null;S.err=null;delete S.f['rn-'+rid_];audit('Round rejected',label(b),why);render();toast('Sent back to '+first(b.owner)+': '+why,{undo:true})},
gk(id){S.f.gk=id;render()}
};
Object.assign(A,{
back(){go(homeOf())},
newTab(){if(S.v!='tabs')go('tabs');else{S.pop=false;S.pal=false;render()}$('#tabname')?.focus()},
newRes(){S.v='bookings';S.bill=null;S.pop=false;S.pal=false;S.err=null;S.modal={k:'res'};render();$('#rn')?.focus()},
dayClose(){S.pop=false;S.pal=false;S.err=null;S.modal={k:'close'};render()},
palOpen(){S.pal=true;S.pop=false;S.pi=0;delete S.f.pq;render()},palClose(){S.pal=false;render()},palScrim(_,el,e){if(e.target===el)A.palClose()},
palRun(j){const x=palV.res?.[+j];if(!x)return;S.recent=[{a:x.a,id:x.id},...S.recent.filter(y=>!(y.a==x.a&&y.id==x.id))].slice(0,4);S.pal=false;delete S.f.pq;
if(x.a=='add'){render();return A.add(x.id)}A[x.a](x.id)},
theme(id){S.theme=id;render()},keys(){S.pop=false;S.pal=false;S.modal={k:'keys'};render()},
clearMq(){delete S.f.mq;S.pg=0;render();$('#mq')?.focus()},
again(id){const[b,last]=findRound(id),out=[];let r=b.rounds.find(x=>x.st=='draft');if(!r){r={id:'r'+(++S.seq.r),items:[],st:'draft',tix:[]};b.rounds.push(r)}
last.items.forEach(i=>{if(!M_(i.m).ok)return out.push(M_(i.m).n);const e=r.items.find(x=>x.m==i.m);e?e.q+=i.q:r.items.push({...i})});if(!r.items.length)b.rounds=b.rounds.filter(x=>x!==r);
render();toast(out.length?'Added the same again, except '+out.join(', ')+' (sold out)':'Same again added. Check it, then send.',{k:out.length?'bad':'ok'})},
pmf(id){S.pmf=id;render()},mcat(id){S.mcat=id;render()},auf(id){S.auf=id;render()},
fill(id){const i=id.indexOf('|'),k=id.slice(0,i),v=id.slice(i+1);S.f[k]=v;if(k=='ptip')delete S.f.tipp;if(S.err?.id==k)S.err=null;render()},
tipP(id){const b=billById(S.pay.bill),mo=money(b),amt=mo.parts[Math.min(S.pay.part,mo.parts.length-1)];S.f.ptip=String(Math.round(amt*+id/10000));S.f.tipp=id;render()},
gcat(id){S.gcat=id;render();document.getElementById('gc-'+id.replace(/\W+/g,''))?.scrollIntoView({behavior:RM.matches?'auto':'smooth',block:'start'})},
gjump(id,_,e){e.preventDefault();document.getElementById(id)?.scrollIntoView({behavior:RM.matches?'auto':'smooth',block:'start'})},
noteOpen(id){const n=S.notes.find(x=>x.id==+id);S.notes=S.notes.filter(x=>x!==n);if(n?.bill&&billById(n.bill)?.open)A.openBill(n.bill);else render()},
findMenu(id){S.mcat='All';delete S.f.amq;S.hl='mi:'+id;go('menu')},
peekItem(id){const x=M_(+id);toast(x.n+': '+(x.ok?ETB(x.p)+', available':'sold out today'),{k:x.ok?'info':'bad'})},
goTicket(id){S.hl='k:'+id;go(me().r=='kitchen'?'kitchen':'bar')},
goRound(id){const c=colOf(board(),id);if(c)S.ocol=c;S.ow='All';delete S.f.oq;S.hl='o:'+id;go('orders')},
osheet(id){S.modal={k:'ord',id};render()},sheetOk(id){S.modal=null;A.approve(id)},sheetRj(id){S.modal=null;S.ocol='pend';S.ow='All';delete S.f.oq;A.rjOpen(id)},
ow(id){S.ow=id;render.still=1;render()},ocol(id){S.ocol=id;render()},
goPay(id){S.pmf='All';delete S.f.pmq;S.hl='p:'+id;go('payments')},
room(no){const s=S.stays.find(x=>x.room==no&&x.st=='in')||S.stays.find(x=>x.room==no&&x.st=='booked');if(s){S.v='rooms';A.stay(s.id)}else{const r=S.rooms.find(x=>x.no==no);toast('Room '+no+' has no guest. Housekeeping status: '+r.st,{k:'info'})}},
goRes(id){S.hl='res:'+id;go('bookings')},goReq(id){S.hl='q:'+id;go('bookings')},goRoom(no){S.hl='hk:'+no;go('hk')},goStaff(id){S.hl='st:'+id;go('staff')}
});

function record(m,ref,manual,why){const b=billById(S.pay.bill),mo=money(b),i=S.pay.part,amt=mo.parts[i],tip=m.startsWith('Room')?0:tipv(),gb=mo.gross||1;
const barG=sum(mo.units.filter(u=>M_(u.m).stn=='bar'),u=>u.net);
S.payments.unshift({id:rid('P'),bill:b.id,part:i,label:label(b),amt,tip,m,ref,by:S.u,at:now(),bar:Math.round(amt*barG/(sum(mo.units,u=>u.net)||1)),sec:b.tab?'Bar':tableOf(b.t).s,manual});
audit(manual?'Manual payment':'Payment',label(b)+': '+ETB(amt)+' by '+m+(ref?' ('+ref+')':''),why);
S.pay.wait=false;S.pay.manual=false;S.err=null;['ptip','tipp','ptender','pref','preason','psur'].forEach(x=>delete S.f[x]);
const after=money(b);if(after.partPaid.every(Boolean)){b.open=false;b.closed=now();const r=S.res.find(x=>x.id==b.res);if(r)r.st='completed';S.modal=null;S.pay=null;S.bill=null;S.v=b.tab?'tabs':NAV[me().r][0][0];toast(label(b)+' paid and closed');}
else{S.pay.part=after.partPaid.findIndex(x=>!x);toast('Part '+(i+1)+' paid')}
render()}
/* ---------- dragging kanban cards ----------
   Mouse: drag after moving 6 px. Touch: press and hold for a quarter second, then drag; a quick swipe still scrolls.
   The column under the pointer lights up pink if the move is allowed and grey if not; near the edges the board and the page scroll. */
const DR={};
document.addEventListener('pointerdown',e=>{const c=e.target.closest('[data-drag]');if(!c||e.button>0||e.target.closest('button:not([data-grab]),a,input,select,textarea,summary,.chip'))return;
const kb=c.closest('[data-kb]'),from=c.closest('[data-col]');if(!kb||!from||!BOARD[kb.dataset.kb])return;
Object.assign(DR,{c,kb:kb.dataset.kb,id:c.dataset.drag,from:from.dataset.col,x:e.clientX,y:e.clientY,pid:e.pointerId,touch:e.pointerType!='mouse',on:false});
if(DR.touch)DR.tm=setTimeout(()=>{if(DR.c)dragStart(DR.x,DR.y)},260)});
function dragStart(x,y){const r=DR.c.getBoundingClientRect(),g=DR.c.cloneNode(true);g.className+=' kb-ghost';g.removeAttribute('data-k');Object.assign(g.style,{width:r.width+'px',left:r.left+'px',top:r.top+'px'});document.body.append(g);
Object.assign(DR,{g,dx:x-r.left,dy:y-r.top,on:true});DR.iv=setInterval(()=>{if(DR.on)dragAt(DR.lx,DR.ly)},40);DR.c.classList.add('kb-src');document.body.classList.add('kb-dragging');if(DR.touch)navigator.vibrate?.(12);dragAt(x,y)}
function dragAt(x,y){DR.lx=x;DR.ly=y;DR.g.style.translate=`${x-DR.dx-parseFloat(DR.g.style.left)}px ${y-DR.dy-parseFloat(DR.g.style.top)}px`;
document.querySelectorAll('.kc.over,.kc.no').forEach(n=>n.classList.remove('over','no'));
const col=document.elementFromPoint(x,y)?.closest(`[data-kb="${DR.kb}"] [data-col]`);DR.to=null;
if(col&&col.dataset.col!=DR.from){const ok=BOARD[DR.kb].can(DR.id,DR.from,col.dataset.col);col.classList.add(ok===true?'over':'no');DR.to=col.dataset.col;DR.why=ok}
const kb=document.querySelector(`[data-kb="${DR.kb}"]`),br=kb?.getBoundingClientRect();if(br){if(x<br.left+48)kb.scrollLeft-=16;else if(x>br.right-48)kb.scrollLeft+=16}
const m=$('.main'),mr=m?.getBoundingClientRect();if(mr){if(y<mr.top+56)m.scrollTop-=14;else if(y>mr.bottom-64)m.scrollTop+=14}}
document.addEventListener('pointermove',e=>{if(!DR.c||e.pointerId!=DR.pid)return;
if(!DR.on){const d=Math.hypot(e.clientX-DR.x,e.clientY-DR.y);if(DR.touch){if(d>10){clearTimeout(DR.tm);DR.c=null}return}if(d<6)return;dragStart(e.clientX,e.clientY)}
dragAt(e.clientX,e.clientY)});
document.addEventListener('touchmove',e=>{if(DR.on)e.preventDefault()},{passive:false});
document.addEventListener('contextmenu',e=>{if(DR.on||DR.c&&DR.touch)e.preventDefault()});
function dragEnd(drop){clearTimeout(DR.tm);clearInterval(DR.iv);if(!DR.c){DR.c=null;return}const{on,kb,id,to,why}=DR;DR.c.classList.remove('kb-src');DR.g?.remove();document.body.classList.remove('kb-dragging');document.querySelectorAll('.kc.over,.kc.no').forEach(n=>n.classList.remove('over','no'));
for(const k in DR)delete DR[k];if(!on)return;DR.t=Date.now();if(!drop||!to)return;if(why!==true){err(why||'That move is not allowed');return}BOARD[kb].move(id,to)}
document.addEventListener('pointerup',e=>{if(DR.c&&e.pointerId==DR.pid)dragEnd(true)});
document.addEventListener('pointercancel',e=>{if(DR.c&&e.pointerId==DR.pid)dragEnd(false)});
document.addEventListener('keydown',e=>{if(e.key=='Escape'&&DR.on){e.stopPropagation();dragEnd(false)}},true);
/* the click that ends a drag does not also press the card */
document.addEventListener('click',e=>{if(DR.t&&Date.now()-DR.t<400){e.stopPropagation();e.preventDefault()}},true);
document.addEventListener('click',e=>{const el=e.target.closest('[data-a]');
if(!el){if((S.pop||S.ibx)&&!e.target.closest('.menu-pop')){S.pop=false;S.ibx=false;render()}return}
if(S.pop&&!el.closest('.menu-pop')&&el.dataset.a!='pop')S.pop=false;
if(S.ibx&&!el.closest('.menu-pop')&&el.dataset.a!='ibx')S.ibx=false;
if(el.disabled||el.getAttribute('aria-disabled')=='true'&&!['table','add'].includes(el.dataset.a))return;
const f=A[el.dataset.a];if(!f)return;if(el.tagName=='BUTTON'&&el.closest('form')&&el.type!='button')return;LAST=el;f(el.dataset.id,el,e);if(!S.pop&&!S.ibx&&$('#root .menu-pop'))render()});
document.addEventListener('input',e=>{const el=e.target;if(!el.id)return;S.f[el.id]=el.value;if(el.id=='ptip')delete S.f.tipp;if(el.id=='pq')S.pi=0;if(el.id=='mq')S.pg=0;if(el.id=='oq')render.still=1;let rr=el.dataset.live!==undefined;if(S.err?.id==el.id){S.err=null;rr=true}if(rr)render()});
document.addEventListener('change',e=>{const el=e.target;if(el.dataset.a2=='price'){const x=M_(+el.dataset.id),v=Math.round(parseFloat(el.value)*100);if(v>0&&v!=x.p){audit('Price change',x.n+' '+ETB(x.p)+' to '+ETB(v));x.p=v;toast('Price updated for new rounds')}return}if(el.tagName=='SELECT'&&el.id){S.f[el.id]=el.value;render()}});
document.addEventListener('submit',e=>{e.preventDefault();const f=e.target.dataset.f;
if(f=='newTab'){const n=F('tabname').trim();if(!n)return err('Enter a guest name','tabname');const b={id:'F-'+(++S.seq.b),open:true,disc:[],split:{mode:'whole',n:2,as:{}},guests:0,tab:n,owner:S.u,opened:now(),rounds:[]};S.bills.push(b);delete S.f.tabname;S.bill=b.id;const then=S.modal?.then;S.modal=null;if(me().r=='bartender'){S.btab=b.id;S.v='take'}else S.v='order';S.pane='menu';if(then)A.add(then);else render()}
if(f=='newRes'){const n=F('rn').trim(),tm=F('rtime').trim(),g=parseInt(F('rg')),t=F('rt')||S.tables[0].id;if(!n||!/^\d{1,2}:\d{2}$/.test(tm)||!(g>0))return err('Enter a name, a time like 21:30 and guests');const[h,mi]=tm.split(':').map(Number),at=new Date(DAY0).setHours(h,mi);
if(S.res.some(r=>r.t==t&&r.st=='booked'&&Math.abs(r.at-at)<120*MIN))return err(tableOf(t).n+' is already booked within 2 hours of '+tm);const tb=tableOf(t);S.res.push({id:rid('R'),n,ph:F('rp'),g,t,at,st:'booked'});['rn','rp','rtime','rg'].forEach(x=>delete S.f[x]);if(S.modal?.k=='res')S.modal=null;S.hl='res:'+S.res[S.res.length-1].id;toast(g>tb.seats?'Saved. Note: '+g+' guests at a '+tb.seats+'-seat table':'Booking saved');render()}
if(f=='guestReq'){const n=F('gn').trim(),p=F('gp').trim();if(!n||!/^0?9\d{8}$/.test(p.replace(/\s/g,'')))return err('Enter your name and a phone like 0911 555 014');
const k=F('gk','room');if(k=='room'){const a=parseInt(F('gfrom','7'))||7,nn=parseInt(F('gin','3'))||3;S.requests.unshift({id:rid('Q'),k:'room',n,ph:p,type:F('gt','std'),in:a,out:a+nn,g:2,note:'',at:now()})}else S.requests.unshift({id:rid('Q'),k:'lounge',n,ph:p,day:0,time:F('gtime','21:00'),g:parseInt(F('gg'))||4,sec:'Lounge',note:'',at:now()});
['gn','gp'].forEach(x=>delete S.f[x]);render();toast('Request received. We will call you to confirm.')}});
document.addEventListener('keydown',e=>{
const t=e.target,typing=!!t.matches?.('input,select,textarea'),k=e.key,staff=S.u&&S.u!='guest';
if((e.metaKey||e.ctrlKey)&&k.toLowerCase()=='k'&&staff&&PALR[me().r]){e.preventDefault();S.pal?A.palClose():A.palOpen();return}
if(S.pal){const n=palV.res?.length||0;
if(k=='ArrowDown'||k=='ArrowUp'){e.preventDefault();if(n){S.pi=(Math.min(S.pi,n-1)+(k=='ArrowDown'?1:-1)+n)%n;render()}return}
if(k=='Enter'){e.preventDefault();if(n)A.palRun(Math.min(S.pi,n-1));return}
if(k=='Escape'||k=='Tab'){e.preventDefault();if(k=='Escape')A.palClose();return}
return}
if(k=='Escape'){if(t.id=='nq'&&t.value){delete S.f.nq;render();return}if(S.modal||S.pop||S.ibx){S.modal=null;S.pop=false;S.ibx=false;S.pay=null;S.err=null;render();return}
if(t.id=='nq'&&t.value){delete S.f.nq;render();return}
if(t.id=='rq'&&t.value){delete S.f.rq;render();return}
if(t.id=='sq'&&t.value){delete S.f.sq;render();return}
if(t.id=='mq'&&t.value){delete S.f.mq;render();return}
if(t.id=='oq'&&t.value){delete S.f.oq;render.still=1;render();return}
if(S.rj){A.rjCancel();return}
if(typing){t.blur();return}
if(S.v=='order')A.back();else if(S.v=='take'&&S.cat)A.cats();return}
if(t.id=='mq'&&k=='Enter'){e.preventDefault();const raw=t.value.trim(),q=norm(raw);if(!q)return;const x=S.menu.filter(x=>me().r!='bartender'||x.stn=='bar').find(x=>x.ok&&q.split(/\s+/).every(w=>norm(x.n+' '+x.c+' '+(x.sc||'')+' '+x.d).includes(w)));if(!x)return err('Nothing available matches “'+raw+'”');S.f.mq='';A.add(x.id);toast('Added '+x.n+'. Keep typing to add more.',{k:'info'});return}
if(t.id?.startsWith('rn-')&&k=='Enter'){e.preventDefault();A.rejectWhy(t.id.slice(3)+'|');return}
if(k=='Tab'&&S.modal){const f=[...document.querySelectorAll('#root .scrim :is(button,input,select,textarea):not(:disabled)')].filter(x=>x.offsetParent);if(f.length&&(e.shiftKey?t===f[0]:t===f[f.length-1])){e.preventDefault();(e.shiftKey?f[f.length-1]:f[0]).focus()}return}
if(typing||e.metaKey||e.ctrlKey||e.altKey||!staff||S.modal)return;
if(k=='/'&&PALR[me().r]){e.preventDefault();A.palOpen();return}
if(k=='?'){e.preventDefault();A.keys();return}
if((S.v=='order'||S.v=='take')&&k.length==1&&/\S/.test(k)){const m=$('#mq');if(m&&m.offsetParent)m.focus();return}
if(/^[1-9]$/.test(k)){const nv=NAV[me().r][+k-1];if(nv)go(nv[0]);return}
if(S.v=='floor'&&me().r!='waiter'&&(k=='ArrowRight'||k=='ArrowLeft')){const i=SECS.indexOf(S.sec);S.sec=SECS[(i+(k=='ArrowRight'?1:SECS.length-1))%SECS.length];render()}});
document.addEventListener('scroll',e=>{const g=e.target;if(!g.classList?.contains('guest'))return;const bar=g.querySelector('.gchips');if(!bar||F('gq'))return;const top=bar.getBoundingClientRect().bottom+16;let cur=null;
for(const c of g.querySelectorAll('.gcat'))if(c.getBoundingClientRect().top<=top)cur=c.id;
g.querySelectorAll('.gchips .chip').forEach(b=>{const on='gc-'+b.dataset.id.replace(/\W+/g,'')==cur;if(on&&!b.classList.contains('on'))chipInView(b);b.classList.toggle('on',on);if(on)S.gcat=b.dataset.id});if(!cur)S.gcat=null},{capture:true,passive:true});
function chipInView(b){const w=b.parentElement,d=b.getBoundingClientRect().left-w.getBoundingClientRect().left-(w.clientWidth-b.offsetWidth)/2;w.scrollBy({left:d,behavior:RM.matches?'auto':'smooth'})}
const repill=()=>{document.querySelectorAll('.pill').forEach(p=>p.style.width='');pills()};addEventListener('resize',repill);document.fonts?.ready?.then(repill);
setInterval(()=>{if(!S||S.u=='guest'||!S.u||S.pal)return;render()},15000);
/* demo only: every 30 s a guest at one of the signed-in waiter's quiet tables presses Call a waiter */
setInterval(()=>{const u=S?.u&&S.u!='guest'?me():null;if(!u||u.r!='waiter'||S.modal||S.pal||S.calls.length>=2)return;
const free=S.tables.filter(t=>S.asg[t.id]==u.id&&!S.calls.some(c=>c.t==t.id));if(!free.length)return;
S.calls.push({t:free[Math.floor(Math.random()*free.length)].id,at:now()});render()},30000);
PHONE.addEventListener?.('change',()=>{if(S?.u&&S.u!='guest')render()});
const start=d=>{if(d&&d.bills){S=d;if(S.v=='approve')S.v='orders';if(S.v=='dayclose')S.v='orders';if(ALIAS[S.v])S.v=ALIAS[S.v]}else seed();render()};
window.claude?.hot?.snapshot?.(()=>S);
window.claude?.hot?.ready?window.claude.hot.ready(start):start(window.claude?.hot?.data);
}
