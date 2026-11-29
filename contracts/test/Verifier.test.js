const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

const DOC = ethers.sha256(ethers.toUtf8Bytes("diploma.pdf contents"));
const OTHER = ethers.sha256(ethers.toUtf8Bytes("another file"));

async function deployFixture() {
  const [owner, issuer2, stranger] = await ethers.getSigners();
  const v = await ethers.deployContract("Verifier");
  return { v, owner, issuer2, stranger };
}

describe("Verifier", function () {
  describe("deployment", function () {
    it("sets deployer as owner and first issuer", async function () {
      const { v, owner } = await loadFixture(deployFixture);
      expect(await v.owner()).to.equal(owner.address);
      expect(await v.isIssuer(owner.address)).to.equal(true);
      expect(await v.totalRegistered()).to.equal(0n);
    });
  });

  describe("issuer management", function () {
    it("owner can add an issuer and an event is emitted", async function () {
      const { v, issuer2 } = await loadFixture(deployFixture);
      await expect(v.addIssuer(issuer2.address)).to.emit(v, "IssuerAdded").withArgs(issuer2.address);
      expect(await v.isIssuer(issuer2.address)).to.equal(true);
    });

    it("non-owner cannot add or remove issuers", async function () {
      const { v, stranger, issuer2 } = await loadFixture(deployFixture);
      await expect(v.connect(stranger).addIssuer(issuer2.address)).to.be.revertedWithCustomError(v, "NotOwner");
      await expect(v.connect(stranger).removeIssuer(issuer2.address)).to.be.revertedWithCustomError(v, "NotOwner");
    });

    it("rejects the zero address", async function () {
      const { v } = await loadFixture(deployFixture);
      await expect(v.addIssuer(ethers.ZeroAddress)).to.be.revertedWithCustomError(v, "ZeroAddress");
    });

    it("owner can remove an issuer, who then cannot register", async function () {
      const { v, issuer2 } = await loadFixture(deployFixture);
      await v.addIssuer(issuer2.address);
      await expect(v.removeIssuer(issuer2.address)).to.emit(v, "IssuerRemoved").withArgs(issuer2.address);
      await expect(v.connect(issuer2).registerDocument(DOC, "x")).to.be.revertedWithCustomError(v, "NotIssuer");
    });

    it("owner can transfer ownership; old owner loses rights", async function () {
      const { v, owner, issuer2 } = await loadFixture(deployFixture);
      await expect(v.transferOwnership(issuer2.address))
        .to.emit(v, "OwnershipTransferred").withArgs(owner.address, issuer2.address);
      expect(await v.owner()).to.equal(issuer2.address);
      await expect(v.addIssuer(owner.address)).to.be.revertedWithCustomError(v, "NotOwner");
      await expect(v.connect(issuer2).transferOwnership(ethers.ZeroAddress)).to.be.revertedWithCustomError(v, "ZeroAddress");
    });
  });

  describe("registerDocument", function () {
    it("stores the record and emits DocumentRegistered", async function () {
      const { v, owner } = await loadFixture(deployFixture);
      await expect(v.registerDocument(DOC, "B.Tech Degree"))
        .to.emit(v, "DocumentRegistered")
        .withArgs(DOC, owner.address, anyValue, "B.Tech Degree");

      const block = await ethers.provider.getBlock("latest");
      const r = await v.verifyDocument(DOC);
      expect(r.exists).to.equal(true);
      expect(r.revoked).to.equal(false);
      expect(r.issuer).to.equal(owner.address);
      expect(r.timestamp).to.equal(BigInt(block.timestamp));
      expect(r.label).to.equal("B.Tech Degree");
      expect(await v.totalRegistered()).to.equal(1n);
    });

    it("lets an added issuer register", async function () {
      const { v, issuer2 } = await loadFixture(deployFixture);
      await v.addIssuer(issuer2.address);
      await v.connect(issuer2).registerDocument(DOC, "ok");
      expect((await v.verifyDocument(DOC)).issuer).to.equal(issuer2.address);
    });

    it("rejects non-issuers", async function () {
      const { v, stranger } = await loadFixture(deployFixture);
      await expect(v.connect(stranger).registerDocument(DOC, "x")).to.be.revertedWithCustomError(v, "NotIssuer");
    });

    it("rejects duplicates so the first registration can never be overwritten", async function () {
      const { v } = await loadFixture(deployFixture);
      await v.registerDocument(DOC, "first");
      await expect(v.registerDocument(DOC, "second"))
        .to.be.revertedWithCustomError(v, "AlreadyRegistered").withArgs(DOC);
      expect((await v.verifyDocument(DOC)).label).to.equal("first");
    });

    it("rejects the empty hash and over-long labels", async function () {
      const { v } = await loadFixture(deployFixture);
      await expect(v.registerDocument(ethers.ZeroHash, "x")).to.be.revertedWithCustomError(v, "EmptyHash");
      await expect(v.registerDocument(DOC, "x".repeat(129))).to.be.revertedWithCustomError(v, "LabelTooLong");
      await v.registerDocument(DOC, "x".repeat(128)); // boundary is allowed
    });
  });

  describe("verifyDocument", function () {
    it("reports unknown hashes as not existing", async function () {
      const { v } = await loadFixture(deployFixture);
      const r = await v.verifyDocument(OTHER);
      expect(r.exists).to.equal(false);
      expect(r.issuer).to.equal(ethers.ZeroAddress);
      expect(r.timestamp).to.equal(0n);
    });

    it("a single changed byte yields a different hash and fails verification", async function () {
      const { v } = await loadFixture(deployFixture);
      await v.registerDocument(DOC, "orig");
      const tampered = ethers.sha256(ethers.toUtf8Bytes("diploma.pdf contentS"));
      expect((await v.verifyDocument(tampered)).exists).to.equal(false);
    });

    it("can be called by anyone", async function () {
      const { v, stranger } = await loadFixture(deployFixture);
      await v.registerDocument(DOC, "x");
      expect((await v.connect(stranger).verifyDocument(DOC)).exists).to.equal(true);
    });
  });

  describe("revokeDocument", function () {
    it("issuer can revoke their own record", async function () {
      const { v, owner } = await loadFixture(deployFixture);
      await v.registerDocument(DOC, "x");
      await expect(v.revokeDocument(DOC)).to.emit(v, "DocumentRevoked").withArgs(DOC, owner.address);
      const r = await v.verifyDocument(DOC);
      expect(r.exists).to.equal(true);
      expect(r.revoked).to.equal(true);
    });

    it("owner can revoke a record created by another issuer", async function () {
      const { v, issuer2 } = await loadFixture(deployFixture);
      await v.addIssuer(issuer2.address);
      await v.connect(issuer2).registerDocument(DOC, "x");
      await v.revokeDocument(DOC); // sent by owner
      expect((await v.verifyDocument(DOC)).revoked).to.equal(true);
    });

    it("another issuer or a stranger cannot revoke", async function () {
      const { v, issuer2, stranger } = await loadFixture(deployFixture);
      await v.addIssuer(issuer2.address);
      await v.registerDocument(DOC, "x");
      await expect(v.connect(issuer2).revokeDocument(DOC)).to.be.revertedWithCustomError(v, "NotAuthorizedToRevoke");
      await expect(v.connect(stranger).revokeDocument(DOC)).to.be.revertedWithCustomError(v, "NotAuthorizedToRevoke");
    });

    it("cannot revoke twice or revoke unknown hashes", async function () {
      const { v } = await loadFixture(deployFixture);
      await expect(v.revokeDocument(DOC)).to.be.revertedWithCustomError(v, "NotRegistered").withArgs(DOC);
      await v.registerDocument(DOC, "x");
      await v.revokeDocument(DOC);
      await expect(v.revokeDocument(DOC)).to.be.revertedWithCustomError(v, "AlreadyRevoked").withArgs(DOC);
    });

    it("a revoked hash cannot be re-registered", async function () {
      const { v } = await loadFixture(deployFixture);
      await v.registerDocument(DOC, "x");
      await v.revokeDocument(DOC);
      await expect(v.registerDocument(DOC, "again")).to.be.revertedWithCustomError(v, "AlreadyRegistered");
    });
  });

  describe("ETH handling", function () {
    it("rejects plain ETH transfers (no receive/fallback)", async function () {
      const { v, owner } = await loadFixture(deployFixture);
      await expect(owner.sendTransaction({ to: await v.getAddress(), value: 1n })).to.be.reverted;
    });
  });
});