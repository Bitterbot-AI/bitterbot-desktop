// Built CSS and the real React Circles surface, using only in-memory fixture RPCs.
// Run from the repo root after a desktop build. No live accounts or model calls.
import { strict as assert } from "node:assert";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";

const dir = resolve("desktop/renderer/src");
const assets = resolve("desktop/dist-renderer/assets");
const css = readFileSync(
  resolve(
    assets,
    readdirSync(assets).find((x) => /^index-.*\.css$/.test(x)),
  ),
  "utf8",
);
const result = await build({
  stdin: {
    loader: "tsx",
    resolveDir: dir,
    contents: `
 import {createRoot} from "react-dom/client";
 import {CirclesView} from "./components/circles/CirclesView";
 createRoot(document.getElementById("app")!).render(<CirclesView/>);
 `,
  },
  bundle: true,
  jsx: "automatic",
  write: false,
  platform: "browser",
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
  plugins: [
    {
      name: "test-gateway",
      setup(b) {
        b.onLoad({ filter: /[\\/]stores[\\/]gateway-store\.ts$/ }, () => ({
          loader: "js",
          contents: `
 const self="ed25519:self",peer="ed25519:peer";
 const circle={circleId:"test",name:"Trip planning",kind:"connection",status:"active",members:[
 {memberPubkey:self,displayName:"Me",role:"creator",isSelf:true},
 {memberPubkey:peer,displayName:"Maya",role:"member",isSelf:false}]};
 const card={cardId:"one",title:"What time should we leave?",revision:"v1",text:"",cardType:"perspectives",updatedAt:0,authorPubkey:peer,slices:[{slot:"perspective",authorPubkey:peer,value:"v1\\nanswer\\nAfter lunch",note:"Train schedule",updatedAt:1}]};
 window.calls=[];
 const state={subscribe:()=>()=>{},status:"connected",request:async(method,p)=>{
 window.calls.push(method);
 switch(method){
 case "circles.status":return {enabled:true,workVersion:1,pubkey:self};
 case "circles.list":return {circles:[circle]};
 case "circles.messages":return {messages:[{messageId:"q",envelopeId:"mq",authorPubkey:peer,direction:"in",kind:"ask",content:"Are you coming?",threadId:"plans:one",createdAt:1}]};
 case "circles.drafts.list":return {model:"local",drafts:[],enabled:true,mode:"request",scopedReview:true,namedHelpers:true};
 case "circles.canvas.list":return {cards:[{...card,slices:[...card.slices]}]};
 case "circles.canvas.slice":card.slices.push({...p,authorPubkey:self,updatedAt:2});return {};
 case "circles.briefing":return {circleId:"test",briefing:{compiledAt:Date.now(),content:"Two messages this week."},chatRecovery:true};
 case "circles.sandbox.state":return {sessions:[],thinkingCardIds:[]};
 default:return {};
 }
 }};
 export const useGatewayStore=Object.assign(s=>s(state),{getState:()=>state,subscribe:state.subscribe});
 `,
        }));
      },
    },
  ],
});
const browser = await chromium.launch({
  channel: process.env.CIRCLES_TEST_CHANNEL || undefined,
  headless: true,
});
try {
  const errors = [];
  for (const width of [320, 390, 620, 760, 980, 1024, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: 780 },
      hasTouch: true,
      isMobile: width < 760,
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(20000);
    await page.route("**/*", (r) =>
      r.request().url() === "http://circles.test/"
        ? r.fulfill({
            contentType: "text/html",
            body: '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="app" style="height:100dvh;display:flex;flex-direction:column;"></div></body></html>',
          })
        : r.abort(),
    );
    await page.goto("http://circles.test/");
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: result.outputFiles[0].text });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const fits = async () =>
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        "page overflow at " + width,
      );
    try {
      await page.getByLabel("Message the circle").waitFor();
      await fits();
      await button("Open private assistant").click();
      await page.getByLabel("Private helper").selectOption("Scout");
      await button("Approve & ask Scout").waitFor();
      await fits();
      await button("Close assistant").tap();
      if ((await button("Work").getAttribute("aria-pressed")) !== "true")
        await button("Work").tap();
      await button("Share answer").waitFor();
      assert.equal(await page.getByText("After lunch", { exact: true }).count(), 0);
      await page.getByLabel("Your independent answer").fill("Before lunch");
      await button("Share answer").tap();
      await page.getByText("After lunch", { exact: true }).waitFor();
      await page.getByText("Before lunch", { exact: true }).waitFor();
      await fits();
      await button("Catch up").tap();
      await page.getByText("Weekly briefing and history").tap();
      await page.getByText("Two messages this week.").waitFor();
      await fits();
      assert(!(await page.evaluate(() => window.calls.includes("circles.assistant.request"))));
      console.log(width + "px passed");
    } catch (error) {
      console.error(
        errors.slice(0, 2),
        await page
          .locator("body")
          .innerText()
          .then((t) => t.slice(0, 340)),
      );
      throw error;
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
