from io import BytesIO
from PIL import Image,ImageDraw
from playwright.sync_api import sync_playwright,expect
def image(rgb):
 p=Image.new("RGB",(600,400),rgb);d=ImageDraw.Draw(p);d.ellipse((220,110,410,300),fill="#ffddaa");out=BytesIO();p.save(out,format="JPEG");return out.getvalue()
a=image("#367788"); b=image("#9c497b")
with sync_playwright() as pw:
 browser=pw.chromium.launch(); page=browser.new_page(viewport={"width":390,"height":844},has_touch=True,is_mobile=True)
 failures=[]; page.on("pageerror",lambda e:failures.append(str(e)))
 network=[]
 page.on("request",lambda r:network.append(r.url))
 page.route("**/*",lambda route:route.continue_() if route.request.url.startswith("http://127.0.0.1:4155/") else route.abort())
 page.goto("http://127.0.0.1:4155/",timeout=90000,wait_until="domcontentloaded")
 page.get_by_label("표시 이름").fill("가상 아기")
 page.locator('input[type=date]').fill("2026-09-01")
 page.get_by_role("button",name="기록 시작하기").click()
 nav=page.get_by_role("navigation",name="주 메뉴")
 nav.get_by_role("button",name="더보기").click()
 expect(page.get_by_role("button",name="사진 설정")).to_be_enabled()
 f=page.locator(".child-photo-controls input[type=file]")
 f.set_input_files({"name":"synthetic-a.jpg","mimeType":"image/jpeg","buffer":a})
 dialog=page.get_by_role("dialog",name="가상 아기 · 사진 맞추기")
 expect(dialog.get_by_text("이 기기에만 저장돼요.")).to_be_visible()
 expect(dialog.get_by_role("button",name="확대",exact=True)).not_to_be_visible()
 stage=dialog.get_by_role("group",name="사진 위치: 화살표로 이동, 더하기 또는 빼기로 확대 및 축소")
 box=stage.bounding_box(); x=box["x"]+box["width"]/2;y=box["y"]+box["height"]/2
 c=page.context.new_cdp_session(page)
 for typ,d in [("touchStart",24),("touchMove",34),("touchMove",41),("touchEnd",0)]:
   pts=[{"id":1,"x":x-d,"y":y},{"id":2,"x":x+d,"y":y}] if d else []
   c.send("Input.dispatchTouchEvent",{"type":typ,"touchPoints":pts})
 expect(stage.locator("img")).to_have_attribute("draggable","false")
 dialog.get_by_text("버튼으로 조정",exact=True).click()
 dialog.get_by_role("button",name="오른쪽으로 이동").click()
 dialog.get_by_role("button",name="확대",exact=True).click()
 dialog.get_by_role("button",name="이 사진 사용").click()
 expect(dialog).not_to_be_visible()
 nav.get_by_role("button",name="홈").click()
 home=page.locator(".baby-picker-photo")
 expect(home).to_be_visible()
 home.evaluate("(img)=>img.decode()")
 assert home.evaluate("(img)=>[img.width,img.naturalWidth,img.naturalHeight]")==[30,256,256]
 corners=home.evaluate("(img)=>{const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d');x.drawImage(img,0,0);return [x.getImageData(0,0,1,1).data, x.getImageData(255,255,1,1).data].map(p=>[...p].slice(0,3))}")
 assert all(min(pixel)>240 for pixel in corners), corners
 def center():
  return home.evaluate("(img)=>{let c=document.createElement('canvas');c.width=c.height=1;let x=c.getContext('2d');x.drawImage(img,0,0,1,1);return Array.from(x.getImageData(0,0,1,1).data);}")
 first=center()
 page.reload(wait_until="domcontentloaded");expect(home).to_be_visible();assert first==center()
 nav.get_by_role("button",name="더보기").click()
 f.set_input_files({"name":"synthetic-b.jpg","mimeType":"image/jpeg","buffer":b})
 dialog.get_by_role("button",name="취소").click()
 nav.get_by_role("button",name="홈").click()
 expect(home).to_be_visible();assert first==center()
 nav.get_by_role("button",name="더보기").click()
 f.set_input_files({"name":"synthetic-b.jpg","mimeType":"image/jpeg","buffer":b})
 dialog.get_by_role("button",name="이 사진 사용").click()
 nav.get_by_role("button",name="홈").click()
 expect(home).to_be_visible();assert first!=center()
 nav.get_by_role("button",name="더보기").click()
 page.get_by_role("button",name="사진 지우기").click()
 expect(page.get_by_role("status").get_by_text("사진을 지웠어요.")).to_be_visible()
 nav.get_by_role("button",name="홈").click()
 expect(home).not_to_be_visible()
 page.reload(wait_until="domcontentloaded");expect(home).not_to_be_visible()
 assert not [url for url in network if "/api/child-photo" in url],network
 assert not failures,failures
 print("PASS actual browser: onboarding, pick, pinch+buttons, save 256px/30px, persistence, cancel, replace, clear, no remote calls")
 browser.close()

