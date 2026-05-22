// swift-tools-version: 5.9

import PackageDescription

let package = Package(
  name: "MaeknoteRecorder",
  platforms: [.macOS(.v14)],
  products: [
    .executable(name: "maeknote-recorder", targets: ["MaeknoteRecorder"])
  ],
  targets: [
    .executableTarget(
      name: "MaeknoteRecorder",
      path: "Sources",
      linkerSettings: [
        .unsafeFlags([
          "-Xlinker", "-sectcreate",
          "-Xlinker", "__TEXT",
          "-Xlinker", "__info_plist",
          "-Xlinker", "Info.plist"
        ])
      ]
    )
  ]
)
