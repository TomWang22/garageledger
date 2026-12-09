// Run in DevTools on the public car detail page, NOT a signed-in account page.
// Captures only the visible reference table; no cookies/storage/credentials.
(()=>{
 if(location.origin!=='https://a9garage.pages.dev'||!/^\/car\/[a-z0-9-]+\/?$/.test(location.pathname)) throw Error('Open a public car detail page first');
 const tables=[...document.querySelectorAll('table')].map(t=>[...t.rows].map(r=>[...r.cells].map(c=>c.innerText.trim())));
 const headings=[...document.querySelectorAll('h1,h2,h3,caption')].map(x=>x.innerText.trim());
 const result={source_url:location.origin+location.pathname,captured_at:new Date().toISOString(),headings,tables};
 const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download=location.pathname.split('/').filter(Boolean).pop()+'-reference.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
})();
