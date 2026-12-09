#!/usr/bin/env python3
"""Rebuild site/ from the Alibi landing (same author, MIT) with Unseen's words and art.

Layout, classes, animations and illustrations are kept exactly; only text, links and the
lettering inside the art change. Run from the repo root:

    python3 scripts/site/reskin.py [path/to/alibi/site]

The script fails if any Alibi/Zcash wording survives in the output.
"""
import json
import re
import shutil
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1] if len(sys.argv) > 1 else Path.home() / "alibi/site").resolve()
OUT = ROOT / "site"
REPO = "https://github.com/subheeksh5599/unseen"
EXPLORER = "https://explorer-test.qday.info"

# ------------------------------------------------------------------ copy (keep the app out)
if (OUT / "dashboard").exists():
    keep = OUT / "dashboard"
    tmp = ROOT / ".dashboard-keep"
    shutil.rmtree(tmp, ignore_errors=True)
    shutil.move(str(keep), tmp)
else:
    tmp = None
shutil.rmtree(OUT, ignore_errors=True)
shutil.copytree(
    SRC,
    OUT,
    ignore=shutil.ignore_patterns("dashboard", "wasm", "wallet", "dashboard.js", "dashboard.css", "Geist*.woff2"),
)
if tmp:
    shutil.move(str(tmp), OUT / "dashboard")

# ------------------------------------------------------------------ words
# Exact original string -> Unseen string. Every key must be found, or the script fails.
TEXT = {
    # head
    "Alibi | Prove your shielded coins predate an incident": "Unseen | Get paid in tUSD8 without being seen",
    # product menu
    "Alibi Wallet": "Receive",
    "Age-aware coin selection keeps your oldest shielded notes untouched until you need them.":
        "Register once and get a private payment address tied to your wallet or agent number.",
    "Alibi Send": "Pay Privately",
    "Builds an Ironwood spend anchored to the last shared checkpoint before an incident.":
        "Type an agent number, see the verified name, pay an address nobody can link to it.",
    "Reads the snapshot a transaction commits to and the block its inputs provably predate.":
        "Checks a disclosed payment against the chain using public data alone.",
    "Checkpoint Grid": "Leak Guard",
    "Shared anchor heights, so every alibi for one incident looks the same on chain.":
        "Refuses the withdrawal habits that exposed half the payments on older systems.",
    "Forgery Lab": "Attack Log",
    "Tries each known way to fake an alibi and records how it is refused.":
        "Every way to redirect a payment, and the on-chain revert that stopped it.",
    # run menu
    "Browser Verifier": "Web App",
    "Runs locally, nothing uploaded": "Keys stay in your browser",
    "Verifier API": "Relayer API",
    "One call per deposit check": "One call per private payment",
    "Rust Crate": "TypeScript SDK",
    "Built on librustzcash": "ERC-8441, vector-checked",
    # nav
    "Coin Age": "Leak Guard",
    "Verify": "Open App",
    # hero
    "Prove Where": "Get Paid",
    "Your Coins Were": "Without Being Seen",
    "SHIELDED BEFORE IT HAPPENED.": "POST-QUANTUM PRIVATE PAYMENTS.",
    "Choose your Alibi surface.": "Choose your Unseen surface.",
    "Prove that shielded ZEC predates an incident without showing a balance, a history or an address, from a wallet, a browser verifier or a command line.":
        "Receive tUSD8 at addresses nobody can link to you, pay any QDay agent by its number, and show your accountant only the payments you choose.",
    "Wallet": "App",
    "Keeps your oldest notes untouched for everyday payments and builds alibi spends against the last shared checkpoint before an incident.":
        "Register once, find payments with a key that never leaves your browser, and withdraw with one signature and no gas.",
    "Paste any Zcash transaction. Read the snapshot it commits to and the block every one of its inputs provably predates.":
        "Open a disclosure file. Each payment in it is checked against the announcement on chain, and nothing else is revealed.",
    "CLI": "SDK",
    "Mainnet": "Live",
    "Build, broadcast and check alibi transactions from a terminal, against testnet first and mainnet when ready.":
        "Make one-time addresses, scan, sign withdrawals and verify disclosures from TypeScript, the same code the app runs.",
    # features
    "BUILT ON THE ZCASH STACK": "BUILT ON QDAY AEVUM",
    "KEEP YOUR ALIBI.": "STAY UNSEEN.",
    "Keep your oldest coins old.": "Get paid without a public trail.",
    "Every payment creates new notes dated to the block they land in. Alibi spends your newest notes first, so the ones that predate an incident are still there on the day an exchange or a swap service asks.":
        "Every payment lands at a fresh one-time address that only your key can recognise. Your clients, your takings and your suppliers stay off the explorer, and the money is there when you need it.",
    "Age-aware coin selection.": "Pay by agent number.",
    "Everyday payments draw from the youngest notes. Older notes are only touched when you ask for an alibi.":
        "Type an ERC-8004 agent number and see its verified name. The money goes to an address nobody else can link to it.",
    "One-tap alibi send.": "Withdraw without leaking.",
    "Pick the incident date. Alibi selects notes older than it, anchors the spend to the shared checkpoint before it and shows exactly what becomes public before you confirm.":
        "Pick a destination. Unseen refuses the habits that expose private payments, then moves the whole balance with one signature and no gas.",
    # mechanism
    "The proof was in every transaction.": "A standard lock, used carefully.",
    "Every shielded spend names a past snapshot of the pool, and its zero-knowledge proof forces each spent coin to be inside that snapshot. Consensus accepts any earlier snapshot. Wallets always pick one from a few blocks ago. Alibi picks the one from before the incident.":
        "Each payment goes to an address made from a secret only the recipient can rebuild, using the ERC-8441 hybrid of ML-KEM-768 and secp256k1. Unseen implements the standard and checks itself against the standard's own test vectors.",
    "No viewing key, no history and no addresses leave the wallet.": "No key or seed ever leaves your browser.",
    "Anyone can check an alibi from the public transaction alone.": "Anyone can check a disclosed payment from public data alone.",
    "A forged snapshot fails the proof, and the network rejects it.": "A redirected payment fails its signature, and tUSD8 rejects it.",
    # guarantees
    "Explore what makes an alibi hold.": "Explore what keeps a payment unseen.",
    "Unforgeable": "Unredirectable",
    "A spend against a snapshot needs every input inside it. A coin received after the incident cannot produce the proof.":
        "The payer's signature commits to the one-time address. Change it and tUSD8 rejects the payment.",
    "Alibi runs inside your wallet. Nothing is uploaded, and the verifier needs only the public transaction.":
        "Unseen runs in your browser. Keys come from one wallet signature and are never uploaded.",
    "Shared checkpoints": "One signature, no gas",
    "Every alibi for one incident uses the same anchor height, so the anchor marks a group of users, not a person.":
        "A one-time address signs one withdrawal that moves everything. It never needs tQDAY.",
    "No blacklist": "Disclose one month",
    "The verifier reports the block your coins predate. The checker applies its own incident dates. Nobody has to be accused.":
        "Hand your accountant chosen payments. Each one checks against the chain; the rest stay hidden.",
    "Age cannot be bought": "Quantum-safe link",
    "Payments always create new notes, so stolen coins cannot acquire an older date by being paid to someone.":
        "Who got paid is locked with ML-KEM-768 and secp256k1 together. Breaking one is not enough.",
    "Open the Verifier": "Open the App",
    # trust
    "Nothing proves more than the protocol itself.": "Nothing proves more than the chain itself.",
    "Alibi adds no new trust. It relies on the anchor rule in the Zcash specification and the network's own consensus check, and shows you where each guarantee lives.":
        "Unseen adds no trusted server. It relies on the ERC-8441 standard and tUSD8's own signature checks, and shows you where each guarantee lives.",
    "Read ZIP 229": "Read ERC-8441",
    # attacks
    "A thief anchors a new coin to an old snapshot. The coin is not in that snapshot, so the proof cannot be built, and a forged one fails verification.":
        "A relayer swaps the one-time address in a signed payment. The signature commits to it, so tUSD8 rejects the transaction.",
    "Backdated snapshot": "Swapped destination",
    "Rejected by consensus": "Rejected by tUSD8",
    "Stolen coins are paid to an honest holder in exchange for older ones. The payment creates new notes dated to the block they land in.":
        "Someone copies the payer's signature and sends it straight to the token, skipping the announcement. Only UnseenPay may use it.",
    "Buying age": "Bare front-run",
    "No date transfers": "Caller refused",
    "One old coin and one new coin go into a single spend. A transaction carries one snapshot, so the new coin forces a recent one.":
        "A compromised relayer edits who a withdrawal goes to. The one-time key signed the recipient, so the token reverts it on chain.",
    "Mixed inputs": "Redirected withdrawal",
    "Builder refuses": "Reverted on chain",
    "Change from an alibi spend is a new note. Alibi selects exact amounts where it can and reports any change before you confirm.":
        "Each one-time key signs exactly once. A withdrawal must move the whole balance, so no second signature is ever needed.",
    "Change outputs": "Partial withdrawal",
    "Disclosed upfront": "Refused upfront",
    "Observers learn the coins are older than block H, which is the claim itself. The shared checkpoint keeps the anchor from identifying you.":
        "Sending a payment to the wallet that registered your keys tells everyone it was yours. The app refuses and says why.",
    "Anchor fingerprint": "Withdraw to your wallet",
    "Cohort anchor": "Leak guard",
    "Merkle paths are rebuilt from compact blocks the wallet already downloads. The server sees no request tied to the alibi.":
        "Nothing is uploaded. Keys come from one wallet signature and scanning runs in your browser over public logs.",
    "Server observation": "Server holds keys",
    "No new query": "No key server",
    "The verifier names no suspects. It returns the block a transaction's inputs predate and leaves incident dates to the checker.":
        "Refunding the address that paid you links both payments in public. The app sends refunds through a fresh address instead.",
    "Accusation risk": "Payer round trip",
    "No list required": "Refused, with a reason",
    "Funds received after the incident cannot prove an alibi yet. Alibi says so plainly instead of producing a weaker claim.":
        "Anyone can announce. Scanners read only announcements from UnseenPay, which announces only when money actually moved.",
    "Late receipts": "Spam announcements",
    "Stated plainly": "Filtered out",
    "A transaction can spend from Sapling, Orchard and Ironwood at once. Each pool carries its own anchor; Alibi locates every one and the latest decides.":
        "Linking a payment to you needs ML-KEM-768 and elliptic-curve keys both broken. A future quantum computer alone is not enough.",
    "Several pools": "Harvest now, decrypt later",
    "Latest anchor decides": "Hybrid lock",
    "Consensus accepts any earlier treestate. Relay policy for old anchors is checked on testnet before any mainnet broadcast.":
        "The payer and the amount stay public, like any tUSD8 transfer, unless the payer is itself a one-time address.",
    "Relay policy": "Payer and amount",
    "Open item": "Public by design",
    "One fact, proven. Nothing else shared.": "Paid. Unseen. Nothing else shared.",
    # footer
    "Anchor rule": "Commitment",
    "Coin age": "One-time keys",
    "ZIP 229": "ERC-8441",
    "ZIP 318": "ERC-5564",
    "ZIP 315": "EIP-3009",
    "Protocol": "ERC-8004",
    "© 2026 Alibi": "© 2026 Unseen",
}

ATTRS = {
    "Alibi proves that shielded ZEC was already inside the Zcash shielded pool before a given block, using the snapshot every shielded spend already commits to. No viewing key, no history, no addresses.":
        "Unseen lets anyone get paid in tUSD8 on QDay Aevum at a one-time address nobody else can link to them, with post-quantum hybrid stealth addresses (ERC-8441), gasless withdrawals and per-payment disclosure.",
}

LINKS = {
    "https://github.com/subheeksh5599/alibi#send-with-alibi": f"{REPO}#a-payment-step-by-step",
    "https://github.com/subheeksh5599/alibi#run-it-yourself": f"{REPO}#-see-it-in-one-command",
    "https://github.com/subheeksh5599/alibi": REPO,
    "https://zips.z.cash/zip-0229": "https://eips.ethereum.org/EIPS/eip-8441",
    "https://zips.z.cash/zip-0318": "https://eips.ethereum.org/EIPS/eip-5564",
    "https://zips.z.cash/zip-0315": "https://eips.ethereum.org/EIPS/eip-3009",
    "https://zips.z.cash/protocol/protocol.pdf": "https://eips.ethereum.org/EIPS/eip-8004",
}

html = (SRC / "index.html").read_text()
missing = []
for old, new in TEXT.items():
    pat = re.compile(r"(>\s*)" + re.escape(old).replace(r"'", r"(?:'|&#39;|&apos;)") + r"(\s*<)")
    html, n = pat.subn(lambda m: m.group(1) + new.replace("&", "&amp;") + m.group(2), html)
    if n == 0:
        missing.append(old)
for old, new in {**ATTRS, **LINKS}.items():
    if old not in html:
        missing.append(old)
    html = html.replace(old, new)
if missing:
    sys.exit("reskin: strings not found in source:\n  " + "\n  ".join(missing))

# The launch CTA points at the app.
html = html.replace('href="/dashboard#/index"', 'href="/dashboard/#/receive"').replace('href="/dashboard"', 'href="/dashboard/"')
(OUT / "index.html").write_text(html)

# ------------------------------------------------------------------ art
IMG = OUT / "assets/img"
ART_TEXT = {
    "$ alibi verify": "$ unseen verify",
    "anchor ok": "signature ok",
    "predates H": "announced",
    "paste a transaction": "paste a disclosure file",
    ">Transaction<": ">Disclosure<",
    "Inputs predate block H": "Payment belongs to agent #12",
    "anchor found in chain history": "announcement found on chain",
    "Shielded balance": "Private balance",
    "12.40 ZEC": "12.40 tUSD8",
    "9.85 ZEC": "9.85 tUSD8",
    "Alibi ready": "Unseen ready",
    ">Alibi<": ">Pay<",
    "Notes older than Sep 24, 2026": "3 private payments found",
    "Spend with alibi": "Withdraw unseen",
    "predates block 3,451,120": "one signature, no gas",
    "Send with alibi": "Pay privately",
    "Incident date": "Pay to",
    "Sep 24, 2026  18:31 UTC": "Agent #12 · verified",
    ">Anchor<": ">One-time address<",
    "Last shared checkpoint before it": "Nobody else can link it",
    "Coins older than block H": "Payer and amount only",
    "Confirm alibi send": "Confirm private payment",
}
for svg in IMG.glob("*.svg"):
    s = svg.read_text()
    t = s
    for old, new in ART_TEXT.items():
        t = t.replace(old, new)
    if t != s:
        svg.write_text(t)

# Coin face: the Z-with-tails becomes a dollar sign (tUSD8).
Z = '<path d="M30 30 H70 L30 70 H70" stroke="#0D0B33" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M50 16 V30 M50 70 V84"'
DOLLAR = '<path d="M68 32 C63 24 38 22 34 35 C30 48 70 50 66 64 C62 78 36 77 31 68" stroke="#0D0B33" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M50 14 V24 M50 76 V86"'
for svg in IMG.glob("*.svg"):
    s = svg.read_text()
    if Z in s:
        svg.write_text(s.replace(Z, DOLLAR))
for old in ["coin-zec", "coin-lg-zec", "coin-stand-zec", "flat-zec"]:
    new = old.replace("zec", "usd")
    (IMG / f"{old}.svg").rename(IMG / f"{new}.svg")
    for f in [OUT / "index.html", *OUT.glob("assets/css/*.css")]:
        f.write_text(f.read_text().replace(f"{old}.svg", f"{new}.svg"))

# Mark: the open "A" becomes a "U" holding a dot (something kept out of sight).
A_PATH = 'd="M10 88 L50 10 L90 88"'
U_PATH = 'd="M20 12 V52 A30 30 0 0 0 80 52 V12"'
for svg in IMG.glob("*.svg"):
    s = svg.read_text()
    if A_PATH in s:
        svg.write_text(s.replace(A_PATH, U_PATH).replace('cy="64" r="11"', 'cy="50" r="11"'))

# Small app tiles carried the "A" glyph; they get the same "U".
for svg in IMG.glob("*.svg"):
    s = svg.read_text()
    if 'd="M24 82 L50 18 L76 82' in s:
        svg.write_text(re.sub(r'd="M24 82 L50 18 L76 82[^"]*"', 'd="M30 22 V56 A20 20 0 0 0 70 56 V22"', s))

# Text outlines in the landing's own heavy face, the way the original art was made.
font = TTFont(SRC / "assets/fonts/AlibabaPuHuiTi-2-105-Heavy.ttf")
cmap, glyphs, hmtx = font.getBestCmap(), font.getGlyphSet(), font["hmtx"]


def outline(text: str) -> tuple[str, int]:
    pen = SVGPathPen(glyphs)
    x = 0
    for ch in text:
        g = cmap[ord(ch)]
        glyphs[g].draw(TransformPen(pen, (1, 0, 0, -1, x, 0)))
        x += hmtx[g][0]
    return pen.getCommands(), x


# Ticker of the stack Unseen is built from (was the Zcash component list).
STACK = ["ERC-8441", "ML-KEM-768", "secp256k1", "ERC-5564", "ERC-6538", "EIP-3009", "ERC-8004",
         "tUSD8", "QDay Aevum", "FIPS 203", "SHA3-256", "Foundry", "viem", "noble"]
for i, word in enumerate(STACK, 1):
    path, adv = outline(word)
    w = round(adv * 0.0369 + 7.5)
    (IMG / f"stack-{i:02d}.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="61" viewBox="0 0 {w} 61" fill="none">'
        f'<g transform="translate(3.6 43.31) scale(0.0369)"><path d="{path}" fill="#FFFFFF"/></g></svg>'
    )

# Wordmark: "Unseen", outlined like the original.
d, x = outline("Unseen")
scale = 0.0322
width = round(43.92 + x * scale + 2, 2)
for name, ink in [("wordmark-dark", "#0D0B33"), ("wordmark-light", "#FFFFFF")]:
    (IMG / f"{name}.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="36" viewBox="0 0 {width} 36" fill="none">'
        f'<g transform="translate(0 1.44) scale(0.3312)"><path {U_PATH} stroke="{ink}" stroke-width="14" '
        f'stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="50" cy="50" r="11" fill="#79EFBD"/></g>'
        f'<g transform="translate(43.92 29.16) scale({scale})"><path d="{d}" fill="{ink}"/></g></svg>'
    )

# ------------------------------------------------------------------ hosting
vercel = json.loads((OUT / "vercel.json").read_text())
relayer = __import__("os").environ.get("UNSEEN_RELAYER_URL", "").rstrip("/")
vercel["rewrites"] = [{"source": "/v1/:path*", "destination": f"{relayer}/v1/:path*"}] if relayer else []
vercel["redirects"] = [{"source": "/app", "destination": "/dashboard/", "permanent": True}]
(OUT / "vercel.json").write_text(json.dumps(vercel, indent=2) + "\n")

# ------------------------------------------------------------------ guard
left = []
for f in [OUT / "index.html", *IMG.glob("*.svg"), *OUT.glob("assets/js/*.js"), *OUT.glob("assets/css/*.css")]:
    for m in re.finditer(r"(?i)alibi|zcash|\bzec\b|ironwood|sapling|orchard|librustzcash|z\.cash", f.read_text(errors="ignore")):
        left.append(f"{f.relative_to(ROOT)}: {m.group(0)}")
if left:
    sys.exit("reskin: old wording survives:\n  " + "\n  ".join(sorted(set(left))[:40]))
print(f"site/ rebuilt from {SRC} ({len(TEXT)} strings, wordmark {width}px wide)")
