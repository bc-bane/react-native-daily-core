// swift-tools-version: 5.9
import PackageDescription

let package = Package(
  name: "DailyCoreContract",
  platforms: [.macOS(.v13)],
  targets: [
    .target(name: "DailyCoreContract"),
    .testTarget(
      name: "DailyCoreContractTests",
      dependencies: ["DailyCoreContract"]
    ),
  ]
)
