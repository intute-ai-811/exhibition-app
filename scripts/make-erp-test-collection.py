"""Make a credential-free, test-only copy of Rahul's original collection."""
import json
from pathlib import Path
root = Path(__file__).resolve().parent.parent
source = root / "ExhibitionApp_ERP.postman_collection.json"
data = json.loads(source.read_text())
data["info"]["name"] = "ExhibitionApp ERP — dedicated TEST exhibition #2"
data["info"]["description"] = (
    "TEST ONLY against production. Use Rahul's personal Compage test account. "
    "Use fictional data and non-identifying photos only. Run 1, 2, 3, 4, 5, 6, 7; "
    "run 6 again before 8, then 9. Set confirmFictionalData=YES before any writes. "
    "Do not export populated credentials, tokens, or a live session. "
    "A current Postman version supporting pm.execution.skipRequest() is required. For a genuinely new fictional visitor, clear clientVisitorId, registeredAt and clientPhotoId manually; do not clear them for a retry."
)
data["variable"] = [{"key": key, "value": value} for key, value in [
    ("appVersion", "1.0"), ("email", ""), ("password", ""), ("token", ""),
    ("company", ""), ("ownerUserId", ""), ("verifiedExhibitionId", ""), ("erpLeadId", ""),
    ("verifiedLeadId", ""), ("clientVisitorId", ""), ("registeredAt", ""),
    ("clientPhotoId", ""), ("photoId", ""), ("confirmFictionalData", ""),
]]
items = data["item"]
def script(item, listen, body):
    item.setdefault("event", [])
    item["event"] = [e for e in item["event"] if e["listen"] != listen]
    item["event"].append({"listen":listen,"script":{"type":"text/javascript","exec":body.strip().splitlines()}})
def raw(i, body):
    items[i]["request"]["body"]["raw"] = json.dumps(body, indent=2).replace('"__TEST_ID__"', '2')
def fixed_url(i, suffix):
    url = items[i]["request"]["url"]
    url["raw"] = "https://api.intute.biz/api" + suffix
    url["protocol"] = "https"
    url["host"] = ["api","intute","biz"]
    url["path"] = ["api"] + suffix.lstrip("/").split("?")[0].split("/")
def guard(i, extra="", write=False):
    body = '''
const cv = pm.collectionVariables;
function requireCondition(condition, message) {
  if (!condition) {
    console.warn(message);
    pm.execution.skipRequest();
    throw new Error(message);
  }
}
requireCondition(!!cv.get("token"), "Run Login first.");
pm.variables.set("token", cv.get("token"));
'''
    if write:
        body += '''
requireCondition(cv.get("company") === "compage" && String(cv.get("verifiedExhibitionId")) === "2", "Run Options and Active exhibitions first; the dedicated test exhibition #2 must be confirmed.");
requireCondition(cv.get("confirmFictionalData") === "YES", "Confirm only fictional test data by setting confirmFictionalData=YES.");
'''
    script(items[i], "prerequest", body + extra)
# Pin all outgoing requests to the documented ERP host.
for i, suffix in enumerate([
    "/auth/login","/exhibition-app/options","/exhibition-app/exhibitions",
    "/exhibition-app/visitors/lookup?email=test01@example.com",
    "/exhibition-app/visitors","/exhibition-app/visitors/{{erpLeadId}}",
    "/exhibition-app/visitors/{{erpLeadId}}","/exhibition-app/visitors/{{erpLeadId}}/photos",
    "/exhibition-app/photos/{{photoId}}",
]):
    fixed_url(i, suffix)
# Clear previous authorization, lead, and photo state on every login attempt.
script(items[0], "prerequest", '''
["token","company","verifiedExhibitionId","erpLeadId","verifiedLeadId","photoId","confirmFictionalData"].forEach(k => pm.collectionVariables.set(k, ""));
''')
script(items[0], "test", '''
const j = pm.response.json();
pm.test("Login succeeded", () => pm.expect(pm.response.code).to.equal(200));
if (pm.response.code === 200 && typeof j.token === "string" && j.token && Number.isSafeInteger(j.user_id) && j.user_id > 0) {
  const cv = pm.collectionVariables;
  if (String(cv.get("ownerUserId")) !== String(j.user_id)) {
    ["clientVisitorId","registeredAt","clientPhotoId"].forEach(k => cv.set(k, ""));
  }
  cv.set("ownerUserId", String(j.user_id));
  cv.set("token", j.token);
}
''')
guard(1, 'cv.set("company", ""); cv.set("verifiedExhibitionId", "");')
script(items[1], "test", '''
const j = pm.response.json();
pm.test("Compage test account", () => pm.expect(j.client.value).to.equal("compage"));
if (pm.response.code === 200 && j.client && j.client.value === "compage") pm.collectionVariables.set("company", "compage");
''')
guard(2, 'cv.set("verifiedExhibitionId", ""); requireCondition(cv.get("company") === "compage", "Confirm Compage via Options first.");')
script(items[2], "test", r'''
const j = pm.response.json();
const norm = name => String(name).trim().replace(/[‐‑‒–—−]/g, "-").replace(/\s+/g, " ").toLowerCase();
const matches = Array.isArray(j) ? j.filter(e => norm(e.name) === "test - exhibitionapp integration") : [];
const valid = pm.response.code === 200 && matches.length === 1 && matches[0].id === 2;
pm.test("Exact test exhibition #2", () => pm.expect(valid).to.equal(true));
if (valid) pm.collectionVariables.set("verifiedExhibitionId", "2");
''')
items[3]["request"]["url"]["query"] = [{"key":"email","value":"test01@example.com"}]
guard(3, 'requireCondition(cv.get("company") === "compage" && String(cv.get("verifiedExhibitionId")) === "2", "Verify the designated test exhibition first.");')
raw(4, {"client_visitor_id":"{{clientVisitorId}}","exhibition_id":2,"name":"TEST Visitor 01","email":"test01@example.com","company_name":"Test Company","importance":"important","comments":"Fictional ERP integration test.","card_ocr_text":"TEST CARD - fictional","registered_at":"{{registeredAt}}"})
guard(4, r'''
if (!cv.get("clientVisitorId")) cv.set("clientVisitorId", require("uuid").v4());
if (!cv.get("registeredAt")) cv.set("registeredAt", new Date().toISOString().replace(/Z$/, "+00:00"));
pm.variables.set("clientVisitorId", cv.get("clientVisitorId"));
pm.variables.set("registeredAt", cv.get("registeredAt"));
cv.set("verifiedLeadId", "");
cv.set("erpLeadId", "");
const payload = JSON.parse(pm.variables.replaceIn(pm.request.body.raw));
requireCondition(payload.exhibition_id === 2 && /^TEST\s+\S/i.test(payload.name) && payload.email === "test01@example.com" && !payload.mobile,
  "Only the fixed fictional visitor payload for test exhibition #2 is allowed.");
''', True)
script(items[4], "test", '''
const j = pm.response.json();
const good = [200,201].includes(pm.response.code) && j.success === true && Number.isSafeInteger(j.erp_lead_id) && j.erp_lead_id > 0;
pm.test("Created or idempotently updated test lead", () => pm.expect(good).to.equal(true));
if (good) pm.collectionVariables.set("erpLeadId", String(j.erp_lead_id));
''')
lead = '''
const id = cv.get("erpLeadId");
requireCondition(/^[1-9][0-9]*$/.test(String(id)), "Create the test visitor first.");
pm.variables.set("erpLeadId", String(id));
'''
guard(5, lead + 'cv.set("verifiedLeadId", "");')
script(items[5], "test", '''
const j = pm.response.json();
const cv = pm.collectionVariables;
const good = pm.response.code === 200 && j.exhibition && j.exhibition.id === 2 && j.client === "compage" && j.client_visitor_id === cv.get("clientVisitorId") && String(j.erp_lead_id) === String(cv.get("erpLeadId"));
pm.test("Lead belongs to dedicated test exhibition and UUID", () => pm.expect(good).to.equal(true));
if (good) cv.set("verifiedLeadId", String(j.erp_lead_id));
''')
verified_lead = lead + '''
requireCondition(String(cv.get("verifiedLeadId")) === String(id), "Run Get visitor to verify test lead ownership first.");
cv.set("verifiedLeadId", "");
'''
raw(6,{"importance":"important","comments":"Fictional test note updated."})
guard(6, verified_lead + '''
const payload = JSON.parse(pm.variables.replaceIn(pm.request.body.raw));
requireCondition(Object.keys(payload).every(k => ["importance","comments"].includes(k)), "This test update only changes priority and fictional comments.");
''', True)
script(items[6], "test", '''
const j = pm.response.json();
pm.test("Updated same test lead", () => pm.expect(pm.response.code === 200 && j.success === true && String(j.erp_lead_id) === String(pm.collectionVariables.get("erpLeadId"))).to.equal(true));
''')
items[7]["request"]["body"]["formdata"][2]["value"] = "{{clientPhotoId}}"
guard(7, verified_lead + '''
if (!cv.get("clientPhotoId")) cv.set("clientPhotoId", require("uuid").v4());
pm.variables.set("clientPhotoId", cv.get("clientPhotoId"));
cv.set("photoId", "");
''', True)
script(items[7], "test", '''
const j = pm.response.json();
const good = [200,201].includes(pm.response.code) && j.success === true && j.photo && Number.isSafeInteger(j.photo.id) && j.photo.id > 0;
pm.test("Test photo uploaded", () => pm.expect(good).to.equal(true));
if (good) pm.collectionVariables.set("photoId", String(j.photo.id));
''')
guard(8, '''
const photoId = cv.get("photoId");
requireCondition(/^[1-9][0-9]*$/.test(String(photoId)), "Upload a fictional test photo first.");
pm.variables.set("photoId", String(photoId));
''')
script(items[8], "test", r'''
pm.test("Authenticated image response", () => {
  pm.expect(pm.response.code).to.equal(200);
  pm.expect(pm.response.headers.get("Content-Type")).to.match(/^image\/(jpeg|png|webp)/i);
});
''')
for item in items:
    item["request"]["description"] = "Dedicated test exhibition #2. No real visitor details or photos."
(root / "ExhibitionApp_ERP_TEST.postman_collection.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
