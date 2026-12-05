/*
import { setGlobalDispatcher, ProxyAgent } from 'undici';
setGlobalDispatcher(new ProxyAgent('http://192.168.1.100:10808'));

*/
import fetchProxy from 'node-fetch';
import { SocksProxyAgent } from 'socks-proxy-agent';

const baleAgent = new SocksProxyAgent('socks5h://127.0.0.1:10808');





import express from 'express';
import 'dotenv/config';
import { text } from 'node:stream/consumers';
import { ok } from 'node:assert';
import { DAY } from 'express-rate-limit';
import { type } from 'node:os';
import { fstat } from 'node:fs';
const app=express();
const PORT=3001;
const addrBotToken = `https://tapi.bale.ai/bot${process.env.BALE_BOT_TOKEN}`;


app.use(express.json());

 const users = new Map();


const charToRight='\u200F';

const menu={ keyboard:[[{text:'✅     ثبت سفارش '}],[{text:'🔎   پیگیری سفارش '}]],

             resize_keyboard:true,
             one_time_keyboard:false};

const addressKeyboard={keyboard:[[{text:'آدرس فعلی من(خودکار)',request_location:true}]],
                       resize_keyboard:true,
                       one_time_keyboard:true};




app.post('/bale/webhook', async (req, res) => {
    res.sendStatus(200);
    const d = req.body;
    try {
        if (d.callback_query) { await handleCallback(d.callback_query); return; }

        const msg = d.message;
        if (!msg) return;
        const chatId = msg.chat.id;
        const user = users.get(chatId);

        if (msg.location) {
            if (user?.step !== 'address') return;
            const { latitude, longitude } = msg.location;
            user.data.location = msg.location;
            const addr = await convertLocToAddr(latitude, longitude);
            if (addr) {
                user.data.address = addr;
                await sendMessageToBaleBot(chatId, 'آدرس تشخیص داده شد:\n' + addr, { reply_markup: menu });
            } else {
                user.data.address = `موقعیت روی نقشه: ${latitude},${longitude}`;
                await sendMessageToBaleBot(chatId, 'آدرس دقیق پیدا نشد ولی موقعیت شما ثبت شد.', { reply_markup: menu });
            }
            user.step = 'dateM';
            await monthButton(chatId);
            return;
        }

        const text = msg.text;
        if (!text) return;

        if (text.includes('ثبت سفارش')) {
            users.delete(chatId);
            await sendAllProducts(chatId);
            await sendMessageToBaleBot(chatId, 'لطفا یک مورد را انتخاب بفرمایید. سپس\n فرم درخواست از شما پرسیده می‌شود. 👆');
            return;
        }
        if (text.includes('پیگیری سفارش')) {
            users.set(chatId, { step: 'trackMobile', data: {} });
            await sendMessageToBaleBot(chatId, 'شماره موبایل ثبت‌شده در سفارش؟');
            return;
        }
        if (!user || text === '/start') {
            users.delete(chatId);
            await sendMessageToBaleBot(chatId, ' 🌟به فروشگاه خوش آمدید ✨', { reply_markup: menu });
            return;
        }

        if (user.step === 'name') {
            user.data.name = text;
            user.step = 'mobile';
            await sendMessageToBaleBot(chatId, 'شماره موبایل؟');
        } else if (user.step === 'mobile') {
            user.data.mobile = text;
            user.step = 'address';
            await sendMessageToBaleBot(chatId,
                'آدرس دریافت محصول را بنویسید، یا دکمه‌ی پایین را بزنید تا آدرس خودکار پر شود.',
                { reply_markup: addressKeyboard });
        } else if (user.step === 'address') {
            user.data.address = text;
            user.step = 'dateM';
            await sendMessageToBaleBot(chatId, 'آدرس ثبت شد.', { reply_markup: menu });
            await monthButton(chatId);
        } else if (user.step === 'trackMobile') {
            user.data.mobile = toLatinDigits(text);
            user.step = 'trackCode';
            await sendMessageToBaleBot(chatId, 'کدرهگیری سفارش؟');
        } else if (user.step === 'trackCode') {
            const code = toLatinDigits(text).toUpperCase();
            await trackingOrder(chatId, user.data.mobile, code);
            users.delete(chatId);
        }
    } catch (e) { console.log(e); }
});
                       




async function handleCallback(cq) {
    const cqId = cq.message.chat.id;
    const user = users.get(cqId);

    if (user?.step === 'dateM' && /^m\d\d$/.test(cq.data)) {
        user.data.dateM = cq.data.slice(1);
        user.step = 'dateD';
        await dayButton(cqId);
        return;
    }
    if (user?.step === 'dateD' && /^d\d\d$/.test(cq.data)) {
        user.data.dateD = cq.data.slice(1);
        await saveOrder(cqId, user);
        return;
    }
    if (cq.data.startsWith('p:')) {
        users.set(cqId, { step: 'name', data: { productCode: cq.data.slice(2) } });
        await sendMessageToBaleBot(cqId, 'نام و نام خانوادگی؟');
    }
}

async function convertLocToAddr(lat, lon) {
    try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=fa&lat=${lat}&lon=${lon}`;
        const response = await fetchProxy(url, {
            agent: baleAgent,
            headers: { 'User-Agent': 'market-bale-bot/1.0' },
            signal: AbortSignal.timeout(8000)
        });
        const data = await response.json();
        return data.display_name || null;
    } catch (e) {
        console.log('KHATAYE ADDRESS:', e.message);
        return null;
    }
}







async function sendMessageToBaleBot(chatId, text, button = {}) {

    try {
        const response = await fetchProxy(`${addrBotToken}/sendMessage`, {
            method: 'POST',
            agent: baleAgent,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text: charToRight + text, ...button })
        });

        return await response.json();
    } catch (err) { console.log('KHATAYE ERSAL BE BOT BALE(func sendMessageToBaleBot):', err.message); }

}





async function saveOrder(chatId,user){

    const dateNow=Intl.DateTimeFormat('fa-IR',{year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const yearJalali=toLatinDigits(dateNow.find(d=>d.type==='year').value);
    const monthJalali=toLatinDigits(dateNow.find(d=>d.type==='month').value);
    const dayJalali=toLatinDigits(dateNow.find(d=>d.type==='day').value);
//if(Number(user.data.dateM)<Number(monthJalali) || (Number(user.data.dateM)===Number(monthJalali) && Number(user.data.dateD)>=Number(dayJalali) ))
if (Number(user.data.dateM) < Number(monthJalali) ||
        (Number(user.data.dateM) === Number(monthJalali) && Number(user.data.dateD) <= Number(dayJalali)))
     return await sendMessageToBaleBot(chatId,'تاریخ انتخابی گذشته است');

const dateDeliveryOfBale=yearJalali+'/'+toLatinDigits(user.data.dateM)+'/'+toLatinDigits(user.data.dateD);

    const baleform = {
        nameSender: user.data.name, nameReciver: user.data.name,
        mobileSender: toLatinDigits(user.data.mobile), mobileReciver: toLatinDigits(user.data.mobile),
        telSender: '', telReciver: '', note: '', comment: ' Bale ',
        address: user.data.address, city: '', lat: user.data.location?.latitude ?? null, lon: user.data.location?.longitude ?? null,
        dateDelivery:dateDeliveryOfBale,
        timeOf: '07:00', timeTo: '19:00',
        items: [[user.data.productCode, { name: user.data.productCode, quantity: 1 }]]
    };

    console.log(JSON.stringify(baleform));
    console.log('TARIKH / / =',dateDeliveryOfBale);


try{

    const response = await fetchProxy('http://localhost:3000/order/save', {
        method: 'POST',        
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(baleform)
    })

    const result = await response.json();

    if (result.success === 'ok'){
         console.log('SUCCESSFULLY SAVE ORDER I DB...', result);
        await sendMessageToBaleBot(chatId, '🌹سپاس ازخریدشما🌹 \n به شمااطمینان میدهیم درتاریخ موردنظرتقدیمتان شود\n\n\nکدرهگیری سفارشتان'+result.trackingCode,{reply_markup:menu});
        users.delete(chatId);

    }
    else{
        console.log('KHATAYE SABTE SEFARESH[DAR SERVERbOT]:',result);
        await sendMessageToBaleBot(chatId, '⛔خطا⛔ \n متاسفانه ثبت سفارش انجام نشد دوباره تلاش بفرمایید');
        
    }



}catch(e){
    console.log('KHATAYE ZAKHIRE AZ TARIGHE PLATFORM [BALE](dar in lahzeh dadaha resideh va dar zamane ersal be server aval khata khorde):',e.message);
    await sendMessageToBaleBot(chatId, '⛔خطا⛔ \n متاسفانه ثبت سفارش انجام نشد دوباره تلاش بفرمایید'+'\n'+'محصول انتخابی'+user.data.productCode);
    }


   

}





async function trackingOrder(chatId,mobile,code) {

    try{
        const response=await fetchProxy(`http://localhost:3000/order/tracking/?mobile=${encodeURIComponent(mobile)}&code=${encodeURIComponent(code)}`);
        const result=await response.json();
        if(response.ok){

            let statusOrder='';
            switch (result.data.status) {
                case 'pending': statusOrder = 'درانتظارتایید 🔜';

                    break;
                case 'processing': statusOrder = 'درحال آماده سازی🎗️';
                    break;
                case 'ready': statusOrder = 'آماده ارسال🚚';
                    break;
                case 'delivery': statusOrder = 'تحویل شد 🎁';
                    break;

                case 'canceled': statusOrder = 'لغو شده ❌';
                    break;
            }
            await sendMessageToBaleBot(chatId, '🟢وضعیت سفارش شما: ' + 
                                                                    (statusOrder ?? JSON.stringify(result.data)) +'\n'+
                                                'زمان ثبت سفارش 🤝' + String(result.data.createdAt).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]) + '\n'+
                                                                    'زمان تحویل سفارش 🎁' + Intl.DateTimeFormat('fa-IR').format(new Date(result.data.dateDelivery)),
                                                                    { reply_markup: menu });
        }else{
            await sendMessageToBaleBot(chatId, 'سفارشی با این مشخصات پیدا نشد⛔', { reply_markup: menu });
        }
    }catch(e){
        console.log('KHATAYE PEYGIRI:',e.message);
        await sendMessageToBaleBot(chatId,'خطادر پیگیری لطفادوباره تلاش بفرمایید');
    }
    
}






async function sendProduct(chatId,code,name,price) {
    const photo=`${process.env.SITE_URL}/public/image/flower/${code}/thumb.webp`;
    const caption=`${charToRight}${name}\nقیمت ریال ${Number(price).toLocaleString('fa-IR')}`;
    const response =await fetchProxy(`${addrBotToken}/sendPhoto`,{
        method:'POST',
        agent: baleAgent,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({chat_id:chatId,photo:photo,caption:caption,

                            reply_markup:{
                                inline_keyboard:[[{text:'ثبت سفارش',callback_data:`p:${code}`}]]
                            }

        })
    });

    return await response.json();
}






async function monthButton(chatId) {
    const response = await fetchProxy(`${addrBotToken}/sendMessage`, {
        method: 'POST', agent: baleAgent, headers:{'Content-Type':'application/json'},
        body:JSON.stringify({


                                chat_id:chatId,
                                text:'برای تاریخ تحویل ماه را انتخاب بفرمایید',
                                reply_markup:{
                                    inline_keyboard: [[{ text: 'فروردین', callback_data: 'm01' }, { text: 'اردیبهشت', callback_data: 'm02' }, { text: 'خرداد', callback_data: 'm03' }],
                                        [{ text: 'تیر', callback_data: 'm04' }, { text: 'مرداد', callback_data: 'm05' }, { text: 'شهریور', callback_data: 'm06' }],
                                        [{ text: 'مهر', callback_data: 'm07' }, { text: 'آبان', callback_data: 'm08' }, { text: 'آذر', callback_data: 'm09' }],
                                        [{ text: 'دی', callback_data: 'm10' }, { text: 'بهمن', callback_data: 'm11' }, { text: 'اسفند', callback_data: 'm12' }]]
                                }


        })
    });

return await response.json();

    
}

async function dayButton(chatId){

    const response = await fetchProxy(`${addrBotToken}/sendMessage`, {
        method: 'POST', agent: baleAgent, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({


            chat_id: chatId,
            text: 'روزتحویل را انتخاب بفرمایید',
            reply_markup: {
                inline_keyboard: [[{ text: 'یکم', callback_data: 'd01' }, { text: 'دوم', callback_data: 'd02' }, { text: 'سوم', callback_data: 'd03' }],
                [{ text: 'چهارم', callback_data: 'd04' }, { text: 'پنجم', callback_data: 'd05' }, { text: 'ششم', callback_data: 'd06' }],
                [{ text: 'هفتم', callback_data: 'd07' }, { text: 'هشتم', callback_data: 'd08' }, { text: 'نهم', callback_data: 'd09' }],
                [{ text: 'دهم', callback_data: 'd10' }, { text: 'یازدهم', callback_data: 'd11' }, { text: 'دوازدهم', callback_data: 'd12' }],
                    [{ text: 'سیزدهم', callback_data: 'd13' }, { text: 'چهاردهم', callback_data: 'd14' }, { text: 'پانزدهم', callback_data: 'd15' }],
                    [{ text: 'شانزدهم', callback_data: 'd16' }, { text: 'هفدهم', callback_data: 'd17' }, { text: 'هجدهم', callback_data: 'd18' }],
                    [{ text: 'نوزده هم', callback_data: 'd19' }, { text: 'بیستم', callback_data: 'd20' }, { text: 'بیست ویکم', callback_data: 'd21' }],
                    [{ text: 'بیست ودوم', callback_data: 'd22' }, { text: 'بیست وسوم', callback_data: 'd23' }, { text: 'بیست وچهارم', callback_data: 'd24' }],
                    [{ text: 'بیست وپنجم', callback_data: 'd25' }, { text: 'بیست وششم', callback_data: 'd26' }, { text: 'بیست وهفتم', callback_data: 'd27' }],
                    [{ text: 'بیست وهشتم', callback_data: 'd28' }, { text: 'بیست ونهم', callback_data: 'd29' }, { text: 'سی ام', callback_data: 'd30' }],
                    [{ text: 'سی ویکم', callback_data: 'd31' }]
                    
            
            
            ]
            }


        })
    });

    return await response.json();


}



//*************************************************************** */

/*****************************************              ROBIKA   */

//************************************************************** */



//#############     بازرس ngrok این مسیرهارو اعلام کرد که روبیکا میپرسد .این دومسیر رو گزاشتم تا روبیکا پیامها را سالم تشخیص دهد
app.head('/receiveUpdate', (req, res) => res.sendStatus(200));
app.head('/receiveInlineMessage', (req, res) => res.sendStatus(200));
//############



const mapRubika=new Map();


const addressBotRubika = `https://botapi.rubika.ir/v3/${process.env.RUBIKA_BOT_TOKEN}`;
const menu_rubika={ rows :[{buttons:[
    {id:'order',type:'Simple',button_text:'ثبت سفارش ✅'},
    {id:'track',type:'Simple',button_text:'پیگیری سفارش 🔎'}    

    ]}] ,

    resize_keyboard:true,
    one_time_keyboard:false


}

async function call(method,data){

    const r = await fetchProxy(`${addressBotRubika}/${method}`,{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(data)
    });
     const result=await r.json();
console.log(result);
    return result;
 
}






app.post('/receiveUpdate',async(req,res)=>{
    res.sendStatus(200);
    console.log(JSON.stringify(req.body?.update));
    console.log('post=/receiveUpdate');
    const chatId=req.body?.update?.chat_id;

    if(req.body.update?.type==='StartedBot' || req.body.update?.new_message?.text==='/start')
        {

       await call('sendMessage', {chat_id:chatId , text: '⭐ خوش آمدید ⭐', chat_keypad: menu_rubika, chat_keypad_type: 'New' });
       
        return await sendAllProductsToRubika(chatId);

    } // start bot

    else if (req.body?.update?.new_message?.aux_data?.button_id === 'track')
      return  console.log('--------');

    else if(req.body?.update?.new_message?.aux_data?.button_id==='order'){
        mapRubika.delete(chatId);
        await call('sendMessage', { chat_id: chatId, text: ' ⭐ خوش آمدید  ⭐', chat_keypad: menu_rubika, chat_keypad_type: 'New' });
        return await sendAllProductsToRubika(chatId);
    }

                    const text=req.body?.update?.new_message?.text;

                    const state=mapRubika.get(chatId);
                    if(!text || !mapRubika.get(chatId)?.step)
                        if(mapRubika.get(chatId)?.step!=='mobile')  return;

                        
                        if(mapRubika.get(chatId)?.step==='name'){
                            mapRubika.set(chatId, {...state, step: 'mobile', name: text });
                            await call('sendMessage', {chat_id: chatId, text: 'شماره موبایل راواردکنید؟'});
                            
                        }
                        else if (mapRubika.get(chatId)?.step === 'mobile') {
                            mapRubika.set(chatId, {...state, step: 'address', mobile: text });

                            if(  mapRubika.get(chatId).location || mapRubika.get(chatId).address ) return;

                            await call('sendMessage', {chat_id: chatId,text: 'لطفاً محل تحویل را روی نقشه انتخاب کنید 👇',
                                inline_keypad: {rows: [{buttons: [{
                                            id: 'delivery_location',
                                            type: 'Location',
                                            button_text: '📍 انتخاب محل تحویل',
                                            button_location: {
                                                type: 'Picker',                       // کاربر خودش نقطه را انتخاب می‌کند
                                                title: 'انتخاب محل تحویل',
                                                default_pointer_location: { longitude: '51.3890', latitude: '35.6892' },
                                                default_map_location: { longitude: '51.3890', latitude: '35.6892' }
                                            }
                                        }]
                                    }]
                                }
                            });//call

                           
                            
                        }
                        else if (mapRubika.get(chatId)?.step === 'address') {

                            
                            if(  mapRubika.get(chatId).address || mapRubika.get(chatId).location) return;

                                mapRubika.set(chatId, { ...state, address: text });
                            await call('sendMessage',{chat_id:chatId,text:'آدرس ثبت شد✅'+'\n'+'اگرمایل به انتخاب محل از روی نقشه هستیدمیتوانید آنراهم انتخاب کنید.درصورت عدم نیاز ادامه◀️رابزنید',
                                inline_keypad: { rows: [{ buttons: [{ id: 'next_date', type: 'Simple', button_text: 'ادامه ⬅️' }] }] }

                            });
                            
                        








                        }
                        else if(mapRubika.get(chatId)?.step==='date'){
                           return ;
                        }

                        

                    });     //receiveUpdate











app.post('/receiveInlineMessage', async (req, res) => {
   
    res.sendStatus(200);
    console.log('post=/receiveInlineMessage',JSON.stringify(req.body));


    const chatId=req.body?.inline_message?.chat_id;
    const codeProduct=req.body?.inline_message?.aux_data?.button_id;
    console.log(chatId,codeProduct);
      
    const buttonId=req.body?.inline_message?.aux_data?.button_id;
    const productName=req.body?.inline_message?.aux_data?.text;
    const state=mapRubika.get(chatId);

    console.log('BUTTON:', buttonId, 'STEP:', mapRubika.get(chatId)?.step); 

    if(buttonId==='delivery_location' && mapRubika.get(chatId)?.step==='address'){
        mapRubika.set(chatId,{...state,location:req.body?.inline_message?.location});

        await call('sendMessage', {
            chat_id: chatId, text: 'موقعیت ثبت شد. اگر خواستید آدرس را هم بنویسید، وگرنه ادامه را بزنید.',
            inline_keypad: { rows: [{ buttons: [{ id: 'next_date', type: 'Simple', button_text: 'ادامه ⬅️' }] }] }
        });
        return;
    }


if(buttonId==='next_date' && state?.step==='address'){
    if(!state?.address && !state.location){
        await call('sendMessage', { chat_id: chatId, text: 'لطفاً حداقل آدرس را بنویسید یا نقشه را انتخاب کنید' });
        return;
    }

        mapRubika.set(chatId, { ...state, step: 'date' });



        await call('sendMessage', {chat_id: chatId, text: ' تاریخ دریافت را مشخص کنید \n \n میتوانید بازدن دکمه پایین 👇 تاریخ را انتخاب کنید📆',
            inline_keypad: {rows: [{ buttons: [{
                        id: 'date', type: 'Calendar', button_text: 'انتخاب تاریخ تحویل📆',
                button_calendar: { type: 'DatePersian', title: 'تاریخ تحویل سفارش', min_year: '0', max_year: '5',default_value:toLatinDigits(Intl.DateTimeFormat('fa-IR',{year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()) ) }
                    }]
                }]
            }
        });
        return;
    }

    if(buttonId==='date' && mapRubika.get(chatId)?.step==='date'){

        mapRubika.set(chatId,{...state,step:'END',date:req.body?.inline_message?.text});
        const done=mapRubika.get(chatId);
        mapRubika.delete(chatId);
        await saveOrderFromRubika(chatId,done);
        
        return;

    }



    if (buttonId && (buttonId !== 'order') && (buttonId !== 'track') && (buttonId!=='delivery_location') && (buttonId!=='date')&&(buttonId!=='next_date')) {

        await call('sendMessage', { chat_id: chatId, text: 'لطفا جهت ثبت سفارش اطلاعات موردنیازرا پاسخ دهید؟' + '\n\n' + 'نام ونام خانوادگی خودرا واردکنید؟' });
        mapRubika.set(chatId, { step: 'name', productCode: buttonId,productName:req.body?.inline_message?.text });

    }//()

    
})// post


async function sendAllProductsToRubika(chatId){

    const products=await loadOfDb();

    if(!products) return;

    for(const product of products){
        
       
      await sendPic(`../public/image/flower/${product.code}/thumb.webp`,chatId,product);
        
        }

    await call('sendMessage', { chat_id: chatId, text: 'لطفاً یک مورد را انتخاب بفرمایید 👆' });
        
    }




import fs from 'fs';
import { looseObject } from 'zod';

async function sendPic(path,chatId,picInfo) {
    
   

    const a=await call('requestSendFile',{type:'Image'});

    const form=new FormData();

    
    form.append('file',new Blob([fs.readFileSync(path)]),'thumb.webp');


    const up=await(await fetchProxy(a.data?.upload_url,{method:'POST',body:form})).json();

    return call('sendFile', {
        chat_id: chatId, file_id: up.data.file_id, text: `${picInfo.name} \n قیمت:${Number(picInfo.price).toLocaleString('fa-IR', Intl.NumberFormat.name)} تومان`,
        inline_keypad: { rows: [{ buttons: [{ id: picInfo.code, type: 'Simple', button_text: `سفارش محصول ${picInfo.name}` }] }] }
    });

    
}

async function saveOrderFromRubika(chatId,data) {

if(data.step!=='END')return;
const { latitude: lat, longitude: lon } = data.location ?? {};
const formBody={ nameSender:data.name,
                 mobileSender:toLatinDigits(data.mobile),
                 comment:'Rubika',
                 dateDelivery:toLatinDigits(data.date),
                 address:data.address || `موقعیت روی نقشه lat:${lat},lon:${lon}`,
                 timeOf:'07:00',
                 timeTo:'19:00',
                 status:'pending',
                 totalPrice:'0',
                 lat:lat,   lon:lon,
                 items:[[data.productCode,{code:data.productCode,name:data.productName,quantity:1}]]
}


    const response=await fetch('http://localhost:3000/order/save',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(formBody)
    });

const result=await response.json();

if(result.success==='ok')
    await call('sendMessage',{chat_id:chatId,text:'ذخیره شد'+'\n'+'شماره رهگیری'+result.trackingCode});
    
}


/*********                      END   RUBIKA                */




async function loadOfDb() {
    const response=await fetch('http://localhost:3000/product/show',{method:'GET'});
    return await response.json();
}
async function sendAllProducts(chatId) {
   

    const products=await loadOfDb();

    for(const p of products){
        const result= await sendProduct(chatId,p.code,p.name,p.price);
        if(!result.ok)
            console.log('KHATAYE ERSAL',p.code,result);
    }
    
}
















app.listen(PORT,async()=>{



    console.log(`server BOT starting... in port ${PORT}`);

try{
    const response=await fetchProxy(`${addrBotToken}/setWebhook`,{
        method:'POST',
        agent: baleAgent,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({url:process.env.BALE_BOT_URL+'/bale/webhook'})
        
    });  

console.log('webhook register?:',await response.json()) ;
}catch(e){console.log(e.message,e,'SERVER BE 🅱️BALE MOTASEL ❌NASHOD❌')}



try{
                                                                                    //استارت اولیه ربات
    const startResMsg=await fetchProxy(`${addressBotRubika}/updateBotEndpoints`,{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({url: process.env.RUBIKA_BOT_URL+'/receiveUpdate',type:'ReceiveUpdate'})
    })
console.log('START BOT RUBIKA:',await startResMsg.json());

                                                                                            //دکمه زدن
const startResClick=await fetchProxy(`${addressBotRubika}/updateBotEndpoints`,{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({url:process.env.RUBIKA_BOT_URL+'/receiveInlineMessage',type:'ReceiveInlineMessage'})
})
console.log('RECEIVE CLICKFROM RUBIKA=',await startResClick.json());





}catch(e){console.log('SERVER ®️RUBIKA VASL ♦️NASHOD♦️ ',e.message,e);}




});



















function toLatinDigits(s) {
    return String(s)
        .replace(/[۰-۹]/g, d => String.fromCharCode(d.charCodeAt(0) - 1728))
        .replace(/[٠-٩]/g, d => String.fromCharCode(d.charCodeAt(0) - 1584))
        .trim();
}