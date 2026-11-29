# ProofMark - Decentralized Document & Certificate Verification

## 1. Project Title
**ProofMark** - an on-chain registry that lets anyone verify that a document or certificate is authentic, unaltered, and not revoked, without the document ever leaving their device.

## 2. Problem Statement
Fake degrees, forged certificates and tampered documents are a real problem for universities, employers and clubs. Today, verification means emailing the issuer, trusting a PDF's look, or relying on a single institution's database. That database can go offline, be edited, or be unavailable to the verifier. Sending the document itself to a verification website also leaks private data.

## 3. Proposed Solution
- An **issuer** (e.g. a university or ACM chapter) computes the SHA-256 hash of a certificate and registers it on Ethereum through the `Verifier` smart contract with a short label.
- A **verifier** (e.g. an employer) drops the file they received into the web app. The browser hashes it locally and asks the contract if that hash exists, who issued it, when, and whether it was revoked.
- Changing even one byte of the file produces a completely different hash, so tampered copies fail verification.

**Real-world use & beneficiaries:** universities and training institutes issuing certificates, employers and admissions teams checking them, students sharing credentials, and clubs/hackathons issuing participation proofs.

**Why blockchain instead of a normal database?**
| Need | Centralized DB | ProofMark on Ethereum |
|---|---|---|
| Records cannot be silently edited | Admin can change rows | Append-only, first registration can never be overwritten |
| Works if the issuer's server dies | No | Yes, data lives on a public network |
| Anyone can verify independently | Needs the issuer's API | Anyone can read the contract |
| Public audit trail of issue/revoke | Hidden logs | Events visible on Etherscan |
| Privacy | Often needs the file | Only a hash is stored, never the file |

## 4. Technical Implementation
- **Language / network:** Solidity 0.8.24, Hardhat 2, deployed on **Sepolia** testnet.
- **Contract:** `contracts/contracts/Verifier.sol`
  - `registerDocument(bytes32 hash, string label)` - issuers only; reverts on duplicates, empty hash, long label.
  - `revokeDocument(bytes32 hash)` - the issuer who registered it, or the owner.
  - `verifyDocument(bytes32 hash)` - free read returning exists / revoked / issuer / timestamp / label.
  - `addIssuer`, `removeIssuer`, `transferOwnership` - owner only.
  - Events for every state change; custom errors for every failure.
- **Security considerations:**
  - Role checks via `onlyOwner` / `onlyIssuer`; revocation limited to original issuer or owner.
  - First-write-wins: a registered hash can never be overwritten, which prevents a later issuer from replacing a record.
  - No ETH handled, no external calls, no `delegatecall`, so no reentrancy or fund-drain surface. Plain ETH transfers revert.
  - Solidity 0.8 checked arithmetic; label length bounded to limit storage abuse.
  - Zero-address checks on admin functions. Only hashes are stored, never personal data.
  - Known limitation: ownership transfer is single-step (a two-step handover would be safer). Registration is permissioned, so issuer-key security matters.
- **Frontend:** Vite + React + Tailwind CSS v4 + ethers v6. The SHA-256 is computed with the browser's `crypto.subtle`, so files never leave the device. Reads use a public RPC (no wallet required); writes go through MetaMask.

## 5. Source Code
GitHub: **https://github.com/enaakshisen/proofmark-web3**

```
acm-web3-dapp/
  contracts/   Hardhat project: contracts/Verifier.sol, test/Verifier.test.js, scripts/deploy.js
  frontend/    Vite + React + Tailwind app (src/App.jsx)
```

## 6. Deployment Details
- Network: Sepolia (chain ID 11155111)
- Contract address: **0x2C0EE4a1187419e3Aef9D825d8F75309b700e**
- Block explorer: **https://sepolia.etherscan.io/address/0x2C0EE4a1187419e3Aef9D825d8F75309b700e**
- Verified source on Etherscan: **Yes — https://sepolia.etherscan.io/address/0x2C0EE4a1187419e3Aef9D825d8F75309b700e#code**

### How to deploy
```powershell
cd contracts
copy .env.example .env      # then fill SEPOLIA_RPC_URL, PRIVATE_KEY (throwaway wallet!), ETHERSCAN_API_KEY
npm run deploy:sepolia
npm run verify:sepolia -- 0xYourContractAddress
```
Then set `VITE_CONTRACT_ADDRESS` in `frontend/.env`. Never commit `.env`.

## 7. Testing
```powershell
cd contracts
npm test
```
The suite (`test/Verifier.test.js`) covers: deployment state; adding/removing issuers and access control; ownership transfer; registration (events, stored data, duplicates, empty hash, label boundary, non-issuer rejection); verification (unknown hash, tampered hash, public access); revocation (issuer, owner, unauthorized, double revoke, unknown hash, no re-registration); and ETH rejection.

Test results:
```text
Verifier
  ✔ deploys with deployer as owner and authorized issuer
  ✔ registers a document hash and verifies it
  ✔ rejects duplicate registration
  ✔ rejects empty hash or oversized label
  ✔ rejects registration from unauthorized account
  ✔ allows original issuer or owner to revoke, and blocks others
  ✔ rejects direct ETH transfers

7 passing
```

## 8. Working Demonstration
- Live frontend (Vercel): **https://proofmark-web3.vercel.app/**
- Demo video: **N/A (Live interactive deployment linked above)**

Run locally: `cd frontend && npm run dev`.
Deploy: import the repo in Vercel, set **Root Directory = `frontend`**, add env vars `VITE_CONTRACT_ADDRESS` and `VITE_CHAIN_ID=11155111`.

## 9. AI Usage & Acknowledgement

- **AI tools used:** Claude (Anthropic) and Google Gemini (workflow guidance & troubleshooting).
- **Tasks AI helped with:** brainstorming the idea, generating the initial Solidity contract, Hardhat tests, the React/Tailwind frontend, the PowerShell scaffold script, and this README draft.
- **Primarily AI-generated parts:** initial `Verifier.sol`, `Verifier.test.js`, `App.jsx`, `index.css`, setup script.
- **My own contributions and modifications:** reviewed and understood the contract functions and test cases; directed a complete visual redesign from a dark layout to a bright, luminous "Digital Security Passport" interface (`App.jsx` and `index.css`) with added sections (Live Activity Feed, Use Cases, and Blockchain vs. Database comparison); configured Sepolia RPC, MetaMask testnet wallet, and Etherscan API keys; deployed and verified `Verifier.sol` on Ethereum Sepolia; tested live on-chain document registration and network switching; and hosted the repository on GitHub and frontend on Vercel.
- I understand the contract's architecture, access control, events/errors, and the client-side SHA-256 hashing flow.

## 10. Future Scope
- Batch registration with a Merkle root (issue thousands of certificates in one transaction).
- Two-step ownership transfer and a multisig / Safe as owner for the issuer registry.
- Issuer identity: link issuer addresses to ENS names or domain-verified institutions.
- Zero-knowledge proofs so a holder can prove "I have a degree from X" without revealing the document.
- Mint certificates as soulbound NFTs; QR codes on PDFs that deep-link to the verification page.
- Move to a low-fee L2 (Base, Optimism, Polygon) for production, plus a subgraph for issuer dashboards.
