from remote import Remote
from playwright.sync_api import sync_playwright
from urllib.request import urlopen
from urllib.error import HTTPError
from unittest.mock import Mock
def val(x):
 a=Mock()
 a.get.return_value=x
 return a
channels=[(val(True),val(str(i)),val('#aabbcc')) for i in range(24)]
r=Remote()
url=r.start("127.0.0.1")
r.publish(channels,True)
try:
 urlopen(url.split('#')[0]+'state')
 raise AssertionError
except HTTPError as e: assert e.code==403
with sync_playwright() as p:
 b=p.webkit.launch()
 a,c=[b.new_page(viewport={'width':1024,'height':768},has_touch=True) for i in range(2)]
 for page in [a,c]:
  page.goto(url)
  page.wait_for_selector('#channels button',state='attached',timeout=4500)
 for language,title in [('English','Send'),('Español','Enviar'),('Français','Envoyer')]:
  a.select_option('#language',label=language)
  assert a.inner_text('#send')==title and c.inner_text('#send')=='Enviar'
 a.click('#options')
 a.click('#none')
 a.locator('#channels button').first.click()
 a.fill('#terms','rosas')
 a.click('#options')
 r.add('13:00',0,'FOH','#00ff00','Olá rosas')
 r.add('13:01',1,'MON','#ff0000','outro')
 r.publish(channels,True)
 a.wait_for_selector('aside',timeout=4500)
 c.wait_for_selector('article:nth-child(2)',timeout=4500)
 assert a.locator('article').count()==1 and not c.is_visible('aside')
 r.clear()
 r.publish(channels,False)
 a.wait_for_timeout(1200)
 assert not a.locator('article').count() and not c.locator('article').count()
 a.fill('#author','Palco')
 a.fill('#draft','Mais voz no monitor')
 a.press('#draft','Enter')
 a.wait_for_function("document.querySelector('#draft').value==='' ",timeout=4500)
 assert list(r.receive())==[['Palco','Base','Mais voz no monitor']]
 r.add('13:05',-1,'Mac · Base → Todos','#edcd92','Recebido')
 r.publish(channels,False)
 for page in [a,c]:
  page.wait_for_selector('article',timeout=4500)
  assert 'Recebido' in page.inner_text('article')
 a.reload()
 a.wait_for_selector('#channels button',state='attached',timeout=4500)
 assert a.inner_text('#send')=='Envoyer'
 assert a.input_value('#terms')=='rosas' and c.input_value('#terms')==''
 r.add('13:06',-1,'Mac · Base → rosas','#edcd92','Verifica a DI')
 r.publish(channels,False)
 a.wait_for_selector('aside',timeout=4500)
 c.wait_for_selector('article:nth-child(2)',timeout=4500)
 assert not c.is_visible('aside')
 r.stop()
 c.wait_for_timeout(1500)
 assert 'Sem ligação' in c.inner_text('#status')
 assert url.split('#')[1]!=r.start('127.0.0.1').split('#')[1]
 r.stop()
 print("PASS")


