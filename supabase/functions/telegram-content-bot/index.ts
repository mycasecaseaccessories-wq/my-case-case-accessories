import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const TELEGRAM_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN")!;
const SECRET_KEYS = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
const SUPABASE_KEY = SECRET_KEYS.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const OWNER_ID = 2122610316;
const SETUP_KEY = Deno.env.get("BOT_SETUP_KEY") ?? "";
const WEBHOOK_SECRET = Deno.env.get("BOT_WEBHOOK_SECRET") ?? "";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };

async function telegram(method: string, body: Record<string, unknown>) {
  const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.description ?? "Telegram API error");
  return result;
}

const MAIN_MENU = {
  keyboard: [
    [{text:"🔎 ရှာဖွေရန်"},{text:"📚 သိမ်းထားတာများ"}],
    [{text:"➕ Content သိမ်းရန်"},{text:"✍️ AI Content ရေးရန်"}],
    [{text:"🤖 AI Settings"}],
    [{text:"❓ Help"}],
  ],
  resize_keyboard:true,
  is_persistent:true,
};
const AI_MENU = {
  keyboard:[
    [{text:"🔑 OpenAI Key"},{text:"🟣 Claude Key"}],
    [{text:"⚙️ AI Provider"},{text:"📡 Connection စစ်ရန်"}],
    [{text:"🗑 API Key ဖျက်ရန်"},{text:"⬅️ ပင်မ Menu"}],
  ],
  resize_keyboard:true,
  is_persistent:true,
};
async function send(chatId:number,text:string,withMenu=false,markup?:any) {
  return await telegram("sendMessage",{chat_id:chatId,text,disable_web_page_preview:true,...(markup?{reply_markup:markup}:withMenu?{reply_markup:MAIN_MENU}:{})});
}
async function setState(userId:number,action:string,payload:Record<string,unknown>={}) {
  const r=await fetch(`${PROJECT_URL}/rest/v1/content_bot_states?on_conflict=telegram_user_id`,{method:"POST",headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${SUPABASE_KEY}`,"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({telegram_user_id:userId,action,payload,updated_at:new Date().toISOString()})});
  if(!r.ok) throw new Error("state write failed");
}
async function getState(userId:number) {
  const r=await fetch(`${PROJECT_URL}/rest/v1/content_bot_states?telegram_user_id=eq.${userId}&select=action,payload&limit=1`,{headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${SUPABASE_KEY}`}});
  if(!r.ok) throw new Error("state read failed");
  const rows=await r.json(); return rows[0]??null;
}
async function clearState(userId:number) {
  await fetch(`${PROJECT_URL}/rest/v1/content_bot_states?telegram_user_id=eq.${userId}`,{method:"DELETE",headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${SUPABASE_KEY}`}});
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

async function searchProducts(query: string) {
  const params = new URLSearchParams({
    select: "id,product_name,product_code,brand_name,category,short_description,full_description,key_features,specifications,retail_price,currency,stock_status,model_compatibility",
    is_active: "eq.true",
    limit: "8",
    order: "updated_at.desc",
  });
  const safe = query.replace(/[(),]/g, " ").trim();
  params.set("or", `(product_name.ilike.*${safe}*,product_code.ilike.*${safe}*,brand_name.ilike.*${safe}*)`);
  const response = await fetch(`${PROJECT_URL}/rest/v1/content_products?${params}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!response.ok) throw new Error("Database search failed");
  return await response.json();
}

async function saveContent(title: string, body: string) {
  const response = await fetch(`${PROJECT_URL}/rest/v1/content_items`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ title, content_type: "sale_post", platform: "facebook", body, status: "draft", source_type: "manual", tags: ["manual", "sale_post"] }),
  });
  if (!response.ok) {
    console.error("Save content failed", await response.text());
    throw new Error("Content သိမ်းဆည်းရာတွင် Database Error ဖြစ်နေပါတယ်။");
  }
  return await response.json();
}

async function listSavedContent() {
  const params = new URLSearchParams({
    select: "id,short_code,title,content_type,status,created_at",
    order: "created_at.desc",
    limit: "10",
  });
  const response = await fetch(`${PROJECT_URL}/rest/v1/content_items?${params}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!response.ok) throw new Error("Content List ကို ဖတ်မရပါဘူး။");
  return await response.json();
}

async function getSavedContent(code: string) {
  const params = new URLSearchParams({
    select: "id,title,body,content_type,status,created_at",
    short_code: `eq.${code.toUpperCase()}`,
    limit: "1",
  });
  const response = await fetch(`${PROJECT_URL}/rest/v1/content_items?${params}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!response.ok) throw new Error("Content ကို ဖတ်မရပါဘူး။");
  return await response.json();
}

async function searchSavedContent(query: string) {
  const terms = [...new Set(query.split(/\s+/).map(x => x.replace(/[(),]/g, "").trim()).filter(x => x.length >= 2))].slice(0, 5);
  const clauses = terms.flatMap(term => {
    const safe = term.replace(/[.*]/g, "");
    return [`title.ilike.*${safe}*`, `body.ilike.*${safe}*`];
  });
  const params = new URLSearchParams({
    select: "id,short_code,title,body,status,created_at",
    or: `(${clauses.join(",")})`,
    order: "created_at.desc",
    limit: "8",
  });
  const response = await fetch(`${PROJECT_URL}/rest/v1/content_items?${params}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!response.ok) {
    console.error("Saved Content search failed", await response.text());
    throw new Error("Saved Content search failed");
  }
  return await response.json();
}

async function updateSavedContent(shortCode: string, body: string) {
  const response = await fetch(`${PROJECT_URL}/rest/v1/content_items?short_code=eq.${shortCode.toUpperCase()}`, {
    method: "PATCH",
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ body, updated_at: new Date().toISOString() }),
  });
  if (!response.ok) throw new Error("Content ပြင်ဆင်ရာတွင် Database Error ဖြစ်နေပါတယ်။");
  return await response.json();
}

async function archiveSavedContent(shortCode: string) {
  const response = await fetch(`${PROJECT_URL}/rest/v1/content_items?short_code=eq.${shortCode.toUpperCase()}`, {
    method: "PATCH",
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ status: "archived", updated_at: new Date().toISOString() }),
  });
  if (!response.ok) throw new Error("Content ကို Archive လုပ်ရာတွင် Database Error ဖြစ်နေပါတယ်။");
  return await response.json();
}

async function callRpc(name: string, args: Record<string, unknown> = {}) {
  const response = await fetch(`${PROJECT_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!response.ok) {
    console.error("AI settings RPC failed", name, await response.text());
    throw new Error("AI Settings ကို ပြင်ဆင်ရာမှာ Database Error ဖြစ်နေပါတယ်။");
  }
  return await response.json().catch(() => null);
}


async function aiSettings(){const r=await fetch(PROJECT_URL+"/rest/v1/content_ai_settings?id=eq.1&select=provider,claude_model,selected_claude_model&limit=1",{headers:{apikey:SUPABASE_KEY,Authorization:"Bearer "+SUPABASE_KEY}});if(!r.ok)throw Error("AI settings read failed");return (await r.json())[0]??{provider:"openai",claude_model:"sonnet"};}
async function providerSet(provider:string){const r=await fetch(PROJECT_URL+"/rest/v1/content_ai_settings?id=eq.1",{method:"PATCH",headers:{apikey:SUPABASE_KEY,Authorization:"Bearer "+SUPABASE_KEY,"Content-Type":"application/json",Prefer:"return=minimal"},body:JSON.stringify({provider,updated_at:new Date().toISOString()})});if(!r.ok)throw Error("Provider update failed");}
async function training(){const h={apikey:SUPABASE_KEY,Authorization:"Bearer "+SUPABASE_KEY};const [a,b]=await Promise.all([fetch(PROJECT_URL+"/rest/v1/content_training_rules?is_active=eq.true&select=title,rule_text,applies_to,priority&order=priority.asc&limit=40",{headers:h}),fetch(PROJECT_URL+"/rest/v1/content_training_examples?is_active=eq.true&select=title,content_type,input_context,example_content,style_tags,quality_rating&order=quality_rating.desc&limit=8",{headers:h})]);if(!a.ok||!b.ok)throw Error("Training data unavailable");return {rules:await a.json(),examples:await b.json()};}
async function aiGenerate(q:string){const [cfg,t,p,ok,ck]=await Promise.all([aiSettings(),training(),searchProducts(q),callRpc("get_mycase_ai_key").catch(()=>null),callRpc("get_mycase_claude_key").catch(()=>null)]);const facts=p.map((x:any)=>({name:x.product_name,brand:x.brand_name,description:x.short_description,details:x.full_description,features:x.key_features,specs:x.specifications,price:x.retail_price,currency:x.currency,stock:x.stock_status,compatibility:x.model_compatibility,warranty:x.warranty_info,source:x.source_url}));const sys="You write persuasive, natural Burmese Facebook sale posts for My Case. Strictly use verified supplied facts and the user's brief. Never invent price, stock, specifications, warranty, compatibility, or claims. Omit unknown facts. Learn style from examples but never copy their product facts. Return ready-to-post copy.";const prompt="Request: "+q+"\nVerified product data: "+JSON.stringify(facts)+"\nTraining rules: "+JSON.stringify(t.rules)+"\nStyle examples: "+JSON.stringify(t.examples)+"\nWrite in Burmese. Do not fabricate.";const out:string[]=[];const prov=String(cfg.provider??"openai").toLowerCase();if(prov==="openai"||prov==="both"){if(typeof ok!=="string"||!ok)throw Error("OpenAI Key မရှိပါ");const z=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+ok,"Content-Type":"application/json"},body:JSON.stringify({model:"gpt-4o-mini",messages:[{role:"system",content:sys},{role:"user",content:prompt}],temperature:.7})});const j=await z.json();if(!z.ok)throw Error(j.error?.message??"OpenAI failed");out.push("🤖 OPENAI\n"+(j.choices?.[0]?.message?.content??""));}
if(prov==="claude"||prov==="both"){if(typeof ck!=="string"||!ck)throw Error("Claude Key မရှိပါ");const m=String(cfg.selected_claude_model??cfg.claude_model??"sonnet").toLowerCase();const model=m.includes("haiku")?"claude-haiku-4-5":m.includes("opus")?"claude-opus-4-5":"claude-sonnet-4-5";const z=await fetch("https://api.anthropic.com/v1/messages",{method:"POST",headers:{"x-api-key":ck,"anthropic-version":"2023-06-01","Content-Type":"application/json"},body:JSON.stringify({model,max_tokens:1800,system:sys,messages:[{role:"user",content:prompt}],temperature:.7})});const j=await z.json();if(!z.ok)throw Error(j.error?.message??"Claude failed");out.push("🟣 CLAUDE\n"+(j.content??[]).filter((x:any)=>x.type==="text").map((x:any)=>x.text).join("\n"));}
if(!out.length)throw Error("Provider must be openai, claude, or both");return out.join("\n\n━━━━━━━━━━━━━━\n\n");}
\nasync function handleMessage(message: any) {
  const fromId = message?.from?.id;
  const chatId = message?.chat?.id;
  if (fromId !== OWNER_ID || !chatId) {
    if (chatId) await send(chatId, "ဒီ Bot ကို My Case Owner ခွင့်ပြုထားသူသာ အသုံးပြုနိုင်ပါတယ်။");
    return;
  }

  let text = String(message.text ?? "").trim();
  if (!text) return;
  if (text === "⬅️ ပင်မ Menu") { await clearState(fromId); await send(chatId,"ပင်မ Menu",true); return; }
  if (text === "🔎 ရှာဖွေရန်") { await setState(fromId,"search"); await send(chatId,"ရှာချင်တဲ့ Product သို့မဟုတ် Content Keyword ကို ပို့ပေးပါ။"); return; }
  if (text === "📚 သိမ်းထားတာများ") text = "/list";
  if (text === "➕ Content သိမ်းရန်") { await setState(fromId,"save_title"); await send(chatId,"Content ခေါင်းစဉ် (Title) ကို ပို့ပေးပါ။"); return; }

  if (text === "🤖 AI Settings") { await send(chatId,"AI Settings ကို ရွေးချယ်ပါ။",false,AI_MENU); return; }
  if (text === "✍️ AI Content ရေးရန်") { await setState(fromId,"ai_generate"); await send(chatId,"Product Name သို့မဟုတ် Content Brief ပို့ပါ။"); return; }
  if (text === "🔑 API Key ထည့်/ပြောင်း" || text === "🔑 OpenAI Key") { await setState(fromId,"set_api_key"); await send(chatId,"OpenAI API Key ကို Private Chat မှာ ပို့ပါ။"); return; }
  if (text === "🟣 Claude Key") { await setState(fromId,"set_claude_key"); await send(chatId,"Claude API Key ကို Private Chat မှာ ပို့ပါ။"); return; }
  if (text === "⚙️ AI Provider") { await setState(fromId,"provider"); await send(chatId,"openai / claude / both ထဲက တစ်ခု ပို့ပါ။"); return; }
  if (text === "📡 Connection စစ်ရန်") { const [a,c,z]=await Promise.all([callRpc("mycase_ai_key_status").catch(()=>false),callRpc("mycase_claude_key_status").catch(()=>false),aiSettings()]); await send(chatId,"OpenAI: "+(a===true?"🟢":"🔴")+" | Claude: "+(c===true?"🟢":"🔴")+"\nProvider: "+z.provider+"\nClaude Model: "+(z.selected_claude_model??z.claude_model??"sonnet"),false,AI_MENU); return; }
  if (text === "🗑 API Key ဖျက်ရန်") { await setState(fromId,"remove_ai_key"); await send(chatId,"openai သို့မဟုတ် claude ပို့ပါ။"); return; }

  if (text === "🔑 API Key ထည့်/ပြောင်း") { await setState(fromId,"set_api_key"); await send(chatId,"OpenAI API Key ကို ဒီ Private Chat မှာ ပို့ပေးပါ။"); return; }
  if (text === "📡 Connection စစ်ရန်") { const st=await callRpc("mycase_ai_key_status"); await send(chatId,st===true?"🟢 API Key ရှိပါတယ်။":"🟡 API Key မထည့်ရသေးပါ။",false,AI_MENU); return; }
  if (text === "🗑 API Key ဖျက်ရန်") { await callRpc("remove_mycase_ai_key"); await send(chatId,"API Key ကို ပိတ်ပြီးပါပြီ။",false,AI_MENU); return; }
  if (text === "❓ Help") { await send(chatId,"Button တွေကနေ Search၊ Content သိမ်းခြင်းနဲ့ AI Settings ကို အသုံးပြုနိုင်ပါတယ်။",true); return; }
  const state = await getState(fromId);

  if(state?.action==="provider"){const p=text.toLowerCase();if(!["openai","claude","both"].includes(p)){await send(chatId,"openai / claude / both ထဲကရွေးပါ။");return;}await providerSet(p);await clearState(fromId);await send(chatId,"✅ Provider: "+p,false,AI_MENU);return;}
  if(state?.action==="remove_ai_key"){const p=text.toLowerCase();if(p==="openai")await callRpc("remove_mycase_ai_key");else if(p==="claude")await callRpc("remove_mycase_claude_key");else{await send(chatId,"openai သို့မဟုတ် claude ပို့ပါ。");return;}await clearState(fromId);await send(chatId,"Key ဖယ်ရှားပြီးပါပြီ。",false,AI_MENU);return;}
  if(state?.action==="ai_generate"){await clearState(fromId);try{const out=await aiGenerate(text);for(let i=0;i<out.length;i+=3800)await send(chatId,out.slice(i,i+3800));await send(chatId,"သိမ်းရန် /save Title ကို အသုံးပြုပါ။",true);}catch(e){await send(chatId,"❌ "+String(e).slice(0,700),true);}return;}
  if(state?.action==="set_claude_key"){if(message.chat?.type!=="private"||chatId!==fromId){await send(chatId,"Private Chat မှာသာ ပို့ပါ။");return;}try{await callRpc("set_mycase_claude_key",{p_key:text});if(message.message_id){try{await telegram("deleteMessage",{chat_id:chatId,message_id:message.message_id});}catch{}}await clearState(fromId);await send(chatId,"✅ Claude API Key ကို Vault ထဲသိမ်းပြီးပါပြီ။",false,AI_MENU);}catch{if(message.message_id){try{await telegram("deleteMessage",{chat_id:chatId,message_id:message.message_id});}catch{}}await send(chatId,"❌ Claude Key သိမ်းမရပါ။");}return;}
  if (state?.action === "set_api_key") {
    if (message.chat?.type !== "private" || chatId !== fromId) { await send(chatId,"API Key ကို Private Chat မှာသာ ပို့ပါ။"); return; }
    try { await callRpc("set_mycase_ai_key",{p_key:text}); if(message.message_id){try{await telegram("deleteMessage",{chat_id:chatId,message_id:message.message_id});}catch{}} await clearState(fromId); await send(chatId,"✅ API Key သိမ်းပြီးပါပြီ။",false,AI_MENU); }
    catch { if(message.message_id){try{await telegram("deleteMessage",{chat_id:chatId,message_id:message.message_id});}catch{}} await send(chatId,"❌ Key သိမ်းမရပါ။ ပြန်စစ်ပြီး ပို့ပါ။"); }
    return;
  }
  if (state?.action === "save_title") { await setState(fromId,"save_body",{title:text}); await send(chatId,"အခု Sale Content အပြည့်အစုံကို ပို့ပေးပါ။"); return; }
  if (state?.action === "save_body") { const title=String(state.payload?.title??"Untitled"); const saved=await saveContent(title,text); await clearState(fromId); await send(chatId,"✅ Content သိမ်းပြီးပါပြီ။\\n"+title+"\\nCode: "+(saved[0]?.short_code??"Saved"),true); return; }
  if (state?.action === "search") { await clearState(fromId); text="/search "+text; }

  if (text === "📚 သိမ်းထားတာများ") text = "/list";
  else if (text === "🤖 AI Settings") text = "/aistatus";
  else if (text === "❓ Help") text = "/help";
  else if (text === "➕ Content သိမ်းရန်") {
    await send(chatId, "Content သိမ်းရန် ဒီပုံစံအတိုင်း Title နဲ့ Content ကို တစ်ခါတည်း ပို့ပါ။\\n\\n/save Product Name\\n\\nဒီနေရာမှာ Content အပြည့်အစုံ Paste လုပ်ပါ။", true);
    return;
  } else if (text === "🔎 ရှာဖွေရန်") {
    await send(chatId, "ရှာဖွေရန် Product သို့မဟုတ် Brand နာမည်နဲ့ Command ပို့ပါ။\\nဥပမာ: /search ANKER", true);
    return;
  }

  const setKeyMatch = text.match(/^\/setkey(?:@\w+)?\s+(\S+)$/i);
  if (setKeyMatch) {
    try {
      await callRpc("set_mycase_ai_key", { p_key: setKeyMatch[1] });
      if (message.message_id) {
        try { await telegram("deleteMessage", { chat_id: chatId, message_id: message.message_id }); } catch (e) { console.error("Could not delete API key message", e); }
      }
      await send(chatId, "✅ OpenAI API Key ကို Central AI Settings ထဲမှာ လုံခြုံစွာ သိမ်းပြီးပါပြီ။ Website နဲ့ Bot နှစ်ခုလုံးက ဒီ Key ကို အသုံးပြုနိုင်ပါမယ်။");
    } catch (e) {
      if (message.message_id) { try { await telegram("deleteMessage", { chat_id: chatId, message_id: message.message_id }); } catch {} }
      await send(chatId, "❌ API Key သိမ်းမရပါဘူး။ Key မှန်ကန်မှုကို စစ်ပြီး ပြန်ကြိုးစားပါ။");
    }
    return;
  }

  if (/^\/aistatus(?:@\w+)?$/i.test(text)) {
    const status = await callRpc("mycase_ai_key_status");
    await send(chatId, status === true ? "🟢 OpenAI API Key ချိတ်ဆက်ထားပါတယ်။ Key အပြည့်အစုံကို လုံခြုံရေးအတွက် မပြသပါဘူး။" : "🟡 OpenAI API Key မထည့်ရသေးပါဘူး။\nထည့်ရန်: /setkey YOUR_OPENAI_API_KEY");
    return;
  }

  if (/^\/removekey(?:@\w+)?$/i.test(text)) {
    await callRpc("remove_mycase_ai_key");
    await send(chatId, "🗑 OpenAI API Key ကို Central Settings မှာ Disable လုပ်ပြီးပါပြီ။ Website နဲ့ Bot နှစ်ခုလုံးက ဆက်အသုံးမပြုနိုင်တော့ပါဘူး။");
    return;
  }

  if (text === "/start" || text === "/help") {
    await send(chatId,
      "မင်္ဂလာပါ။ My Case Content Library Bot ပါ။\n\n" +
      "အသုံးပြုနိုင်တဲ့ Command များ\n" +
      "/search [product] — Product ရှာရန်\n" +
      "/product [product] — Product အချက်အလက်ကြည့်ရန်\n" +
      "/save [title] + content — Content သိမ်းရန်\n" +
      "/list — သိမ်းထားသော Content ကြည့်ရန်\n" +
      "/get [Code] — Content ပြန်ဖတ်ရန်\n" +
      "/setkey [API Key] — AI Key ထည့်ရန်\n" +
      "/aistatus — AI Key အခြေအနေ\n" +
      "/removekey — AI Key ပိတ်ရန်\n" +
      "/help — အသုံးပြုပုံ\n\n" +
      "ဥပမာ: /search MOFT Dynamic Folio\n\n" +
      "အောက်က Menu Button တွေကိုနှိပ်ပြီး အသုံးပြုနိုင်ပါတယ်။"
    , true);
    return;
  }

  const editMatch = text.match(/^\/edit(?:@\w+)?\s+([a-z0-9]{8})\n([\s\S]+)$/i);
  if (editMatch) {
    const updated = await updateSavedContent(editMatch[1], editMatch[2].trim());
    if (!updated.length) {
      await send(chatId, "ဒီ Code နဲ့ Content မတွေ့ပါဘူး။ /list နဲ့ ပြန်စစ်ပါ။");
      return;
    }
    await send(chatId, `✅ Content ပြင်ဆင်ပြီးပါပြီ။\nCode: ${updated[0].short_code}\nTitle: ${updated[0].title}`);
    return;
  }

  const deleteMatch = text.match(/^\/delete(?:@\w+)?\s+([a-z0-9]{8})$/i);
  if (deleteMatch) {
    const archived = await archiveSavedContent(deleteMatch[1]);
    if (!archived.length) {
      await send(chatId, "ဒီ Code နဲ့ Content မတွေ့ပါဘူး။ /list နဲ့ ပြန်စစ်ပါ။");
      return;
    }
    await send(chatId, `🗃 Content ကို ဖျက်မယ့်အစား Archive လုပ်ထားပါပြီ။\nCode: ${archived[0].short_code}`);
    return;
  }

  if (/^\/list(?:@\w+)?$/i.test(text)) {
    const items = await listSavedContent();
    if (!items.length) {
      await send(chatId, "သိမ်းထားတဲ့ Content မရှိသေးပါဘူး။");
      return;
    }
    const lines = items.map((item: any, i: number) => `${i + 1}. ${item.title} · ${item.short_code} · ${item.status}`);
    const keyboard = items.map((item: any) => [
      { text: "📄 " + String(item.title).slice(0, 20), callback_data: "view_" + item.short_code },
      { text: "✏️ Edit", callback_data: "edit_" + item.short_code },
      { text: "🗃 Archive", callback_data: "archive_" + item.short_code },
    ]);
    await send(chatId, "📚 သိမ်းထားတဲ့ Content ၁၀ ခု\\n\\n" + lines.join("\\n"), false, { inline_keyboard: keyboard });
    return;
  }

  const getMatch = text.match(/^\/get(?:@\w+)?\s+([a-z0-9]{8})$/i);
  if (getMatch) {
    const items = await getSavedContent(getMatch[1]);
    if (!items.length) {
      await send(chatId, "ဒီ ID နဲ့ Content မတွေ့ပါဘူး။ /list နဲ့ ID ကို ပြန်စစ်ပါ။");
      return;
    }
    const item = items[0];
    const output = `📄 ${item.title}\nStatus: ${item.status}\nCode: ${item.short_code}\n\n${item.body}`;
    for (let i = 0; i < output.length; i += 3800) await send(chatId, output.slice(i, i + 3800));
    return;
  }

  const saveLines = text.split("\n");
  if (/^\/save(?:@\w+)?\s+/i.test(saveLines[0] ?? "") && saveLines.length >= 2) {
    const title = saveLines[0].replace(/^\/save(?:@\w+)?\s+/i, "").trim();
    const body = saveLines.slice(1).join("\n").trim();
    if (!title || !body) {
      await send(chatId, "သိမ်းမယ့် Title နဲ့ Content ကို /save Title ပြီး နောက်တစ်ကြောင်းမှာ ထည့်ပေးပါ။");
      return;
    }
    if (body.length > 12000) {
      await send(chatId, "Content က စာလုံးအရမ်းများနေပါတယ်။ 12,000 characters အောက် ခွဲပြီးပို့ပေးပါ။");
      return;
    }
    const saved = await saveContent(title, body);
    await send(chatId, `✅ Content ကို Draft အဖြစ် သိမ်းပြီးပါပြီ။\nTitle: ${title}\nID: ${saved[0]?.id ?? "saved"}\nStatus: Draft`);
    return;
  }

  const match = text.match(/^\/(?:search|product)(?:@\w+)?\s+(.+)$/i);
  if (match) {
    const query = match[1].trim();
    if (query.length < 2) {
      await send(chatId, "ရှာဖွေမယ့် Product Name သို့မဟုတ် Code ထည့်ပေးပါ။");
      return;
    }
    const savedContents = await searchSavedContent(query);
    if (savedContents.length) {
      for (const item of savedContents) {
        await send(chatId, `📝 ${item.title}\nCode: ${item.short_code}\nStatus: ${item.status}\n\nပြန်ဖတ်ရန်: /get ${item.short_code}`);
      }
    }
    const products = await searchProducts(query);
    if (!products.length && !savedContents.length) {
      await send(chatId, `“${query}” ကို Product Data နဲ့ သိမ်းထားတဲ့ Content နှစ်ခုလုံးမှာ မတွေ့သေးပါဘူး။`);
      return;
    }
    for (const p of products) {
      const features = Array.isArray(p.key_features)
        ? p.key_features.map((x: any) => typeof x === "string" ? x : x?.name ?? x?.value ?? "").filter(Boolean).slice(0, 5)
        : [];
      const lines = [
        `📦 <b>${escapeHtml(p.product_name)}</b>`,
        p.product_code ? `Code: ${escapeHtml(p.product_code)}` : "",
        p.brand_name ? `Brand: ${escapeHtml(p.brand_name)}` : "",
        p.category ? `Category: ${escapeHtml(p.category)}` : "",
        p.retail_price != null ? `Price: ${escapeHtml(p.retail_price)} ${escapeHtml(p.currency)}` : "",
        `Stock: ${escapeHtml(p.stock_status)}`,
        p.short_description ? escapeHtml(p.short_description) : "",
        features.length ? `\nFeatures:\n• ${features.map(escapeHtml).join("\n• ")}` : "",
        p.source_url ? `\nSource: ${escapeHtml(p.source_url)}` : "",
      ].filter(Boolean);
      await telegram("sendMessage", { chat_id: chatId, text: lines.join("\n"), parse_mode: "HTML", disable_web_page_preview: true });
    }
    return;
  }

  await send(chatId, "Command ကို နားမလည်ပါဘူး။ /help ကိုနှိပ်ပြီး အသုံးပြုပုံကြည့်ပါ။");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const url = new URL(req.url);
  if (url.pathname.endsWith("/setup")) {
    if (url.searchParams.get("key") !== SETUP_KEY) {
      return new Response("Not found", { status: 404 });
    }
    try {
      const me = await telegram("getMe", {});
      const webhookUrl = `${PROJECT_URL}/functions/v1/telegram-content-bot`;
      await telegram("setWebhook", {
        url: webhookUrl,
        secret_token: WEBHOOK_SECRET,
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: true,
      });
      return Response.json({ ok: true, bot: me.result.username, webhook: "configured" });
    } catch (error) {
      return Response.json({ ok: false, error: String(error) }, { status: 500 });
    }
  }

  if (req.method !== "POST") return Response.json({ ok: true, service: "My Case Telegram Bot" });
  if (req.headers.get("x-telegram-bot-api-secret-token") !== WEBHOOK_SECRET) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const update = await req.json();
    if (update.message) await handleMessage(update.message);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Telegram update failed", error);
    return Response.json({ ok: false }, { status: 200 });
  }
});
