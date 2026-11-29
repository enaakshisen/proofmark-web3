// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title  Verifier
 * @notice On-chain registry of document fingerprints (SHA-256 hashes).
 *         Authorized issuers (e.g. a university) register the hash of a certificate;
 *         anyone can later check whether a given file's hash is registered, who
 *         issued it, when, and whether it has since been revoked.
 *
 * @dev    Only hashes are stored, never document contents, so no private data
 *         goes on-chain. The contract holds no ETH and makes no external calls,
 *         which removes the reentrancy and fund-drain attack surface.
 *
 *         Roles:
 *           - owner:   adds/removes issuers, can revoke any record, can hand over ownership.
 *           - issuer:  can register documents and revoke the ones they registered.
 *           - anyone:  can verify (read-only, free).
 */
contract Verifier {
    // ---------------------------------------------------------------------
    // Types & storage
    // ---------------------------------------------------------------------

    struct Record {
        address issuer;    // who registered the hash
        uint64  timestamp; // block time of registration (0 means "not registered")
        bool    revoked;   // true once the issuer/owner revoked it
        string  label;     // short human-readable note, e.g. "B.Tech Degree - Asha Roy"
    }

    uint256 public constant MAX_LABEL_BYTES = 128;

    address public owner;
    uint256 public totalRegistered;

    mapping(address => bool)    public isIssuer;
    mapping(bytes32 => Record)  private _records;

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------

    event IssuerAdded(address indexed issuer);
    event IssuerRemoved(address indexed issuer);
    event DocumentRegistered(bytes32 indexed docHash, address indexed issuer, uint64 timestamp, string label);
    event DocumentRevoked(bytes32 indexed docHash, address indexed revokedBy);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    // ---------------------------------------------------------------------
    // Custom errors (cheaper than revert strings and easy to decode in the UI)
    // ---------------------------------------------------------------------

    error NotOwner();
    error NotIssuer();
    error ZeroAddress();
    error EmptyHash();
    error LabelTooLong();
    error AlreadyRegistered(bytes32 docHash);
    error NotRegistered(bytes32 docHash);
    error AlreadyRevoked(bytes32 docHash);
    error NotAuthorizedToRevoke();

    // ---------------------------------------------------------------------
    // Modifiers
    // ---------------------------------------------------------------------

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyIssuer() {
        if (!isIssuer[msg.sender]) revert NotIssuer();
        _;
    }

    // ---------------------------------------------------------------------
    // Constructor
    // ---------------------------------------------------------------------

    /// @dev The deployer becomes both owner and the first issuer.
    constructor() {
        owner = msg.sender;
        isIssuer[msg.sender] = true;
        emit OwnershipTransferred(address(0), msg.sender);
        emit IssuerAdded(msg.sender);
    }

    // ---------------------------------------------------------------------
    // Owner administration
    // ---------------------------------------------------------------------

    function addIssuer(address account) external onlyOwner {
        if (account == address(0)) revert ZeroAddress();
        isIssuer[account] = true;
        emit IssuerAdded(account);
    }

    function removeIssuer(address account) external onlyOwner {
        isIssuer[account] = false;
        emit IssuerRemoved(account);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    // ---------------------------------------------------------------------
    // Core logic
    // ---------------------------------------------------------------------

    /// @notice Register a document fingerprint. First registration wins; a hash can never be overwritten.
    function registerDocument(bytes32 docHash, string calldata label) external onlyIssuer {
        if (docHash == bytes32(0)) revert EmptyHash();
        if (bytes(label).length > MAX_LABEL_BYTES) revert LabelTooLong();
        if (_records[docHash].timestamp != 0) revert AlreadyRegistered(docHash);

        uint64 ts = uint64(block.timestamp);
        _records[docHash] = Record({issuer: msg.sender, timestamp: ts, revoked: false, label: label});
        unchecked { totalRegistered += 1; } // cannot realistically overflow

        emit DocumentRegistered(docHash, msg.sender, ts, label);
    }

    /// @notice Mark a record as revoked (e.g. certificate issued by mistake). The record stays on-chain.
    ///         Callable by the issuer who registered it, or by the owner.
    function revokeDocument(bytes32 docHash) external {
        Record storage r = _records[docHash];
        if (r.timestamp == 0) revert NotRegistered(docHash);
        if (r.revoked) revert AlreadyRevoked(docHash);
        if (msg.sender != r.issuer && msg.sender != owner) revert NotAuthorizedToRevoke();

        r.revoked = true;
        emit DocumentRevoked(docHash, msg.sender);
    }

    /// @notice Look up a fingerprint. Free to call, no wallet needed.
    /// @return exists    true if the hash was ever registered
    /// @return revoked   true if it has been revoked
    /// @return issuer    address that registered it (zero if not registered)
    /// @return timestamp registration time in unix seconds (zero if not registered)
    /// @return label     the issuer's note
    function verifyDocument(bytes32 docHash)
        external
        view
        returns (bool exists, bool revoked, address issuer, uint64 timestamp, string memory label)
    {
        Record storage r = _records[docHash];
        return (r.timestamp != 0, r.revoked, r.issuer, r.timestamp, r.label);
    }
}