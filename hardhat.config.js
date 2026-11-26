require("@nomicfoundation/hardhat-toolbox");

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    // viaIR: createCampaign takes many parameters, which is "stack too deep" for the default compiler
    settings: { optimizer: { enabled: true }, viaIR: true },
  },
  networks: {
    localhost: { url: "http://127.0.0.1:8545" },
  },
};
