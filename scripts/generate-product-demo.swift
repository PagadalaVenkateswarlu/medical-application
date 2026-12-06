import AVFoundation
import AppKit
import CoreVideo
import Foundation

enum Visual {
    case hero
    case location
    case catalog
    case requests
    case profile
    case operations
    case reports
    case privacy
    case team
    case orderDesk
    case intelligence
    case connections
    case launch
}

struct DemoScene {
    let kicker: String
    let title: String
    let narration: String
    let visual: Visual
    let accent: NSColor
}

struct SceneTiming {
    let voiceDuration: Double
    let videoDuration: Double
}

let isPreview = CommandLine.arguments.contains("--preview")
let allScenes = [
    DemoScene(
        kicker: "MEET THE PLATFORM",
        title: "A clearer path from search to store",
        narration: "Meet Venkateswara Medical Store: a responsive marketplace for nearby pharmacy discovery, plus a workspace for store owners and staff. This is a product walkthrough using demonstration data.",
        visual: .hero,
        accent: NSColor(hex: 0x68D8A5)
    ),
    DemoScene(
        kicker: "FOR CUSTOMERS",
        title: "Start with the place, not the product",
        narration: "Customers begin with a place: current location, map selection, or a city or locality. Nearby search is limited to twenty-five kilometers, so customers can explore participating stores in their area.",
        visual: .location,
        accent: NSColor(hex: 0x69D6DF)
    ),
    DemoScene(
        kicker: "LOCAL CATALOG",
        title: "See what nearby stores list",
        narration: "Browse each store's public medicine listings and availability. Search suggestions help find listed products; they are not substitutions or medical advice. Confirm the exact name and strength directly with the pharmacy.",
        visual: .catalog,
        accent: NSColor(hex: 0xA6A1FF)
    ),
    DemoScene(
        kicker: "CUSTOMER REQUESTS",
        title: "Keep the pharmacy in control",
        narration: "If an item isn't listed, a customer can send a consented sourcing request to a selected pharmacy, with quantity, a search screenshot, and delivery details. Customers can review request status and download a manually prepared bill. There is no online payment or delivery service in this release.",
        visual: .requests,
        accent: NSColor(hex: 0xFFC66D)
    ),
    DemoScene(
        kicker: "STORE PROFILE + INVENTORY",
        title: "Your public details, your catalog",
        narration: "Store owners manage public shop details and map coordinates in Profile. Inventory tracks medicine records and stock, with public listings controlled by the store. Low-stock and expiry observations help the team organize work. Owners can also enter source-linked, pharmacist-reviewed leaflet summaries.",
        visual: .profile,
        accent: NSColor(hex: 0x68D8A5)
    ),
    DemoScene(
        kicker: "DAILY OPERATIONS",
        title: "The essentials in one workspace",
        narration: "Record sales and purchases, prepare printable bills, and review activity through calendar and reports. The overview brings sales, stock, low-stock reminders, and activity into one place.",
        visual: .operations,
        accent: NSColor(hex: 0x69D6DF)
    ),
    DemoScene(
        kicker: "CUSTOMER CARE + PRIVACY",
        title: "Stay connected. Handle data carefully.",
        narration: "Customers can chat with participating stores, review their own requests and statuses, and download an electronic bill when the pharmacy has prepared one. Owner-only customer history is based on consented sale details. Privacy tools support customer exports, verified erasure requests, and audit history.",
        visual: .privacy,
        accent: NSColor(hex: 0xA6A1FF)
    ),
    DemoScene(
        kicker: "TEAM ACCESS",
        title: "Give each teammate the right access",
        narration: "Owners invite staff and grant specific inventory or non-prescription sales access. Customer details, bills, reports, privacy tools, and team administration remain owner-only.",
        visual: .team,
        accent: NSColor(hex: 0xFFC66D)
    ),
    DemoScene(
        kicker: "ONLINE ORDER DESK",
        title: "Useful signals. Human decisions.",
        narration: "Order requests remain human-controlled. Owners can sort, search and filter the inbox, see age and review status, and copy static response drafts. No order data is sent to an AI service by these local tools. Prescription-required requests need responsible pharmacist review.",
        visual: .orderDesk,
        accent: NSColor(hex: 0x68D8A5)
    ),
    DemoScene(
        kicker: "AI, WITH BOUNDARIES",
        title: "Assistance for finding, not prescribing",
        narration: "Optional, customer-opt-in AI matching is limited to public catalog names and safe store-support intents, with fixed server-built replies. Operational insights are deterministic. No diagnosis, treatment, dose, or medicine recommendations.",
        visual: .intelligence,
        accent: NSColor(hex: 0x69D6DF)
    ),
    DemoScene(
        kicker: "FLEXIBLE WORKSPACE",
        title: "A familiar feel across screens",
        narration: "Supplier connections open public searches, not live ordering or verified stock. Choose light or dark mode and a color palette across responsive phone and desktop layouts.",
        visual: .connections,
        accent: NSColor(hex: 0xA6A1FF)
    ),
    DemoScene(
        kicker: "A TRANSPARENT DEMO",
        title: "Explore the workflow. Review before launch.",
        narration: "This is a demo and deployment scaffold, not a production-ready service. Live identity and cloud setup, pharmacy verification, payment, delivery, independent security testing, and qualified regulatory and privacy review are not included. Use synthetic data only. Venkateswara Medical Store: clearer workflows, with people making the decisions.",
        visual: .launch,
        accent: NSColor(hex: 0xFFC66D)
    ),
]
let scenes = isPreview ? Array(allScenes.prefix(2)) : allScenes

let width = 1080
let height = 1920
let framesPerSecond = 30
let interScenePause = 0.15
let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let outputFolder = root.appendingPathComponent("public/demo", isDirectory: true)
let outputBasename = isPreview ? "preview" : "venkateswara-pharmacy-platform-demo"
let outputURL = outputFolder.appendingPathComponent("\(outputBasename).mp4")
let subtitlesURL = outputFolder.appendingPathComponent("\(outputBasename).srt")
let tempFolder = FileManager.default.temporaryDirectory.appendingPathComponent("venkateswara-demo-\(UUID().uuidString)", isDirectory: true)

func runSay(text: String, output: URL) throws {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/usr/bin/say")
    process.arguments = ["-v", "Aman", "-r", "175", "-o", output.path, text]
    try process.run()
    process.waitUntilExit()
    guard process.terminationStatus == 0 else {
        throw NSError(domain: "DemoVideo", code: Int(process.terminationStatus), userInfo: [NSLocalizedDescriptionKey: "Local narration failed for a video scene."])
    }
}

func formatTimestamp(_ seconds: Double) -> String {
    let milliseconds = Int((seconds * 1000).rounded())
    let hours = milliseconds / 3_600_000
    let minutes = (milliseconds % 3_600_000) / 60_000
    let secs = (milliseconds % 60_000) / 1000
    let millis = milliseconds % 1000
    return String(format: "%02d:%02d:%02d,%03d", hours, minutes, secs, millis)
}

func color(_ hex: UInt32, alpha: CGFloat = 1) -> NSColor {
    NSColor(
        calibratedRed: CGFloat((hex >> 16) & 0xFF) / 255,
        green: CGFloat((hex >> 8) & 0xFF) / 255,
        blue: CGFloat(hex & 0xFF) / 255,
        alpha: alpha
    )
}

extension NSColor {
    convenience init(hex: UInt32) {
        self.init(
            calibratedRed: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: 1
        )
    }
}

func font(_ size: CGFloat, weight: NSFont.Weight = .regular) -> NSFont {
    NSFont(name: weight == .bold ? "AvenirNext-DemiBold" : "AvenirNext-Regular", size: size)
        ?? NSFont.systemFont(ofSize: size, weight: weight)
}

func drawText(
    _ text: String,
    in rect: CGRect,
    size: CGFloat,
    color: NSColor,
    weight: NSFont.Weight = .regular,
    alignment: NSTextAlignment = .left,
    lineSpacing: CGFloat = 4
) {
    let paragraph = NSMutableParagraphStyle()
    paragraph.alignment = alignment
    paragraph.lineBreakMode = .byWordWrapping
    paragraph.lineSpacing = lineSpacing
    NSAttributedString(
        string: text,
        attributes: [
            .font: font(size, weight: weight),
            .foregroundColor: color,
            .paragraphStyle: paragraph,
        ]
    ).draw(in: rect)
}

func roundedRect(_ rect: CGRect, radius: CGFloat, fill: NSColor, stroke: NSColor? = nil, lineWidth: CGFloat = 1) {
    let path = NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius)
    fill.setFill()
    path.fill()
    if let stroke {
        stroke.setStroke()
        path.lineWidth = lineWidth
        path.stroke()
    }
}

func drawCircle(_ x: CGFloat, _ y: CGFloat, _ diameter: CGFloat, _ fill: NSColor) {
    fill.setFill()
    NSBezierPath(ovalIn: CGRect(x: x, y: y, width: diameter, height: diameter)).fill()
}

func drawLine(_ points: [(CGFloat, CGFloat)], color: NSColor, width: CGFloat = 2) {
    guard let first = points.first else { return }
    let path = NSBezierPath()
    path.lineWidth = width
    path.lineCapStyle = .round
    path.lineJoinStyle = .round
    path.move(to: NSPoint(x: first.0, y: first.1))
    for point in points.dropFirst() {
        path.line(to: NSPoint(x: point.0, y: point.1))
    }
    color.setStroke()
    path.stroke()
}

func drawTag(_ title: String, x: CGFloat, y: CGFloat, width: CGFloat, accent: NSColor) {
    roundedRect(CGRect(x: x, y: y, width: width, height: 44), radius: 22, fill: accent.withAlphaComponent(0.13))
    drawText(title, in: CGRect(x: x + 12, y: y + 10, width: width - 24, height: 25), size: 15, color: accent, weight: .bold, alignment: .center)
}

func drawMockWindow(_ scene: DemoScene, progress: Double) {
    let x: CGFloat = 72
    let y: CGFloat = 690
    let w: CGFloat = 936
    let h: CGFloat = 630
    let offset = CGFloat(sin(progress * .pi * 2) * 5)
    let card = CGRect(x: x, y: y + offset, width: w, height: h)
    roundedRect(card, radius: 30, fill: color(0xF9FBFA), stroke: color(0xFFFFFF, alpha: 0.8), lineWidth: 2)

    drawCircle(x + 32, y + 28 + offset, 40, color(0xE2F3EA))
    drawText("V", in: CGRect(x: x + 32, y: y + 34 + offset, width: 40, height: 30), size: 22, color: color(0x286D4F), weight: .bold, alignment: .center)
    drawText("VENKATESWARA", in: CGRect(x: x + 86, y: y + 26 + offset, width: 250, height: 24), size: 16, color: color(0x263B30), weight: .bold)
    drawText("PHARMACY WORKSPACE", in: CGRect(x: x + 86, y: y + 49 + offset, width: 280, height: 19), size: 11, color: color(0x718078), weight: .bold)
    drawCircle(x + w - 105, y + 30 + offset, 14, color(0xE5EDE8))
    drawCircle(x + w - 70, y + 30 + offset, 14, color(0xE5EDE8))
    drawCircle(x + w - 39, y + 25 + offset, 38, scene.accent.withAlphaComponent(0.24))

    drawLine([(x + 30, y + 88 + offset), (x + w - 30, y + 88 + offset)], color: color(0xE7ECE8), width: 1)
    let ix = x + 34
    let iy = y + 117 + offset

    switch scene.visual {
    case .hero:
        drawText("A good day to take care.", in: CGRect(x: ix, y: iy, width: 700, height: 46), size: 26, color: color(0x253B30), weight: .bold)
        drawText("A clear view of your store activity.", in: CGRect(x: ix, y: iy + 44, width: 650, height: 28), size: 16, color: color(0x77847C))
        drawMetric("SALES", "Today", x: ix, y: iy + 98, accent: color(0x68A982))
        drawMetric("IN STOCK", "Inventory", x: ix + 270, y: iy + 98, accent: color(0x56A8C7))
        drawMetric("TO REVIEW", "Reminders", x: ix + 540, y: iy + 98, accent: color(0xD29A55))
        drawChart(x: ix, y: iy + 275, width: 830, height: 155, accent: scene.accent)
    case .location:
        drawText("Choose an area to explore", in: CGRect(x: ix, y: iy, width: 600, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawTag("CURRENT LOCATION", x: ix, y: iy + 53, width: 224, accent: color(0x2F8763))
        drawTag("CITY OR LOCALITY", x: ix + 245, y: iy + 53, width: 220, accent: color(0x408DA7))
        drawMap(x: ix, y: iy + 118, width: 830, height: 300, accent: scene.accent)
    case .catalog:
        drawText("Nearby public listings", in: CGRect(x: ix, y: iy, width: 700, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawSearchBar(x: ix, y: iy + 54, width: 830, placeholder: "Search listed medicines")
        drawStoreCard(x: ix, y: iy + 128, title: "Participating pharmacy", sub: "Listed availability · confirm with store", accent: scene.accent)
        drawStoreCard(x: ix, y: iy + 258, title: "Nearby pharmacy", sub: "Store-published catalog details", accent: color(0x69A482))
    case .requests:
        drawText("A clear request journey", in: CGRect(x: ix, y: iy, width: 700, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawTag("CUSTOMER CONSENT", x: ix, y: iy + 55, width: 245, accent: color(0x39885F))
        drawLine([(ix + 80, iy + 205), (ix + 415, iy + 205), (ix + 750, iy + 205)], color: color(0xDCE8DF), width: 8)
        let steps = [("1", "Request sent"), ("2", "Store review"), ("3", "Status update")]
        for (index, item) in steps.enumerated() {
            let cx = ix + 80 + CGFloat(index) * 335
            drawCircle(cx - 29, iy + 176, 58, scene.accent.withAlphaComponent(index == 1 ? 0.32 : 0.17))
            drawText(item.0, in: CGRect(x: cx - 18, y: iy + 192, width: 36, height: 25), size: 18, color: color(0x286D4F), weight: .bold, alignment: .center)
            drawText(item.1, in: CGRect(x: cx - 110, y: iy + 255, width: 220, height: 35), size: 16, color: color(0x34483D), weight: .bold, alignment: .center)
        }
        drawTag("NO ONLINE PAYMENT", x: ix + 270, y: iy + 337, width: 280, accent: color(0xA16A28))
    case .profile:
        drawText("Public store profile", in: CGRect(x: ix, y: iy, width: 600, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawField("Shop name", x: ix, y: iy + 65, width: 430)
        drawField("City or locality", x: ix, y: iy + 150, width: 430)
        drawField("Customer contact", x: ix, y: iy + 235, width: 430)
        drawTag("PUBLIC LISTING", x: ix, y: iy + 335, width: 225, accent: color(0x39885F))
        drawMap(x: ix + 490, y: iy + 57, width: 320, height: 325, accent: scene.accent)
    case .operations:
        drawText("One workspace for daily tasks", in: CGRect(x: ix, y: iy, width: 700, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawTaskCard("Inventory", "Stock and expiry", x: ix, y: iy + 70, accent: color(0x56A8C7))
        drawTaskCard("Sales", "Record transactions", x: ix + 278, y: iy + 70, accent: color(0x68A982))
        drawTaskCard("Purchases", "Track supplier entries", x: ix + 556, y: iy + 70, accent: color(0xD29A55))
        drawChart(x: ix, y: iy + 270, width: 830, height: 160, accent: scene.accent)
    case .reports:
        drawText("Activity at a glance", in: CGRect(x: ix, y: iy, width: 700, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawChart(x: ix, y: iy + 70, width: 505, height: 330, accent: scene.accent)
        drawCalendarCard(x: ix + 540, y: iy + 70, width: 290, height: 330, accent: color(0x68A982))
    case .privacy:
        drawText("Customer care, with owner controls", in: CGRect(x: ix, y: iy, width: 760, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawTaskCard("Store chat", "Customer support", x: ix, y: iy + 75, accent: color(0x56A8C7))
        drawTaskCard("Request history", "Consent-based records", x: ix + 278, y: iy + 75, accent: color(0xA16BB1))
        drawPrivacyList(x: ix, y: iy + 280, width: 830, accent: scene.accent)
    case .team:
        drawText("Owner-controlled staff access", in: CGRect(x: ix, y: iy, width: 760, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawRoleCard("Inventory access", "Overview · Inventory · Out of stock", x: ix, y: iy + 90, accent: color(0x56A8C7))
        drawRoleCard("Sales entry", "Current non-prescription items", x: ix + 440, y: iy + 90, accent: color(0x68A982))
        drawTag("OWNER-ONLY DATA STAYS RESTRICTED", x: ix + 190, y: iy + 360, width: 450, accent: color(0xA16A28))
    case .orderDesk:
        drawText("A focused, local-only queue", in: CGRect(x: ix, y: iy, width: 700, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawMetric("NEEDS ACTION", "Requests", x: ix, y: iy + 70, accent: color(0xD29A55))
        drawMetric("PHARMACIST REVIEW", "Human check", x: ix + 278, y: iy + 70, accent: color(0xB96A74))
        drawMetric("OPEN 24+ HOURS", "Age signal", x: ix + 556, y: iy + 70, accent: color(0x56A8C7))
        drawSearchBar(x: ix, y: iy + 280, width: 530, placeholder: "Search and filter requests")
        drawTag("NO AI REQUESTS", x: ix + 570, y: iy + 280, width: 240, accent: color(0x39885F))
    case .intelligence:
        drawText("A narrow, transparent AI boundary", in: CGRect(x: ix, y: iy, width: 790, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawRoleCard("Customer opt-in", "Optional matching", x: ix, y: iy + 95, accent: color(0x56A8C7))
        drawRoleCard("Public catalog", "Allowlisted store items", x: ix + 440, y: iy + 95, accent: color(0x68A982))
        drawTag("FIXED SUPPORT REPLIES · NOT MEDICAL ADVICE", x: ix + 126, y: iy + 365, width: 580, accent: color(0x805BBA))
    case .connections:
        drawText("Tools that help teams stay organized", in: CGRect(x: ix, y: iy, width: 790, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawTaskCard("Public supplier search", "Links open external search pages", x: ix, y: iy + 80, accent: color(0x56A8C7))
        drawPaletteRow(x: ix, y: iy + 255, accent: scene.accent)
    case .launch:
        drawText("Before any real customer data", in: CGRect(x: ix, y: iy, width: 790, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawTaskCard("Demo build", "Synthetic data only", x: ix, y: iy + 80, accent: color(0x56A8C7))
        drawTaskCard("Not connected", "No payment or delivery", x: ix + 278, y: iy + 80, accent: color(0xD29A55))
        drawTaskCard("Review required", "Cloud · security · compliance", x: ix + 556, y: iy + 80, accent: color(0xB96A74))
        drawTag("VERIFY LAUNCH READINESS BEFORE GO-LIVE", x: ix + 165, y: iy + 315, width: 500, accent: scene.accent)
    }
}

func drawMetric(_ label: String, _ detail: String, x: CGFloat, y: CGFloat, accent: NSColor) {
    roundedRect(CGRect(x: x, y: y, width: 255, height: 130), radius: 18, fill: color(0xFFFFFF), stroke: color(0xE4ECE6))
    drawCircle(x + 18, y + 18, 12, accent)
    drawText(label, in: CGRect(x: x + 39, y: y + 16, width: 195, height: 24), size: 12, color: color(0x718078), weight: .bold)
    drawText(detail, in: CGRect(x: x + 20, y: y + 58, width: 215, height: 45), size: 21, color: color(0x263B30), weight: .bold)
}

func drawChart(x: CGFloat, y: CGFloat, width: CGFloat, height: CGFloat, accent: NSColor) {
    roundedRect(CGRect(x: x, y: y, width: width, height: height), radius: 18, fill: color(0xFFFFFF), stroke: color(0xE4ECE6))
    for row in 0..<4 {
        let yy = y + 35 + CGFloat(row) * (height - 65) / 3
        drawLine([(x + 25, yy), (x + width - 25, yy)], color: color(0xEDF1EE), width: 1)
    }
    let values: [CGFloat] = [0.35, 0.54, 0.46, 0.78, 0.61, 0.9, 0.68, 0.82]
    let barWidth = (width - 100) / CGFloat(values.count * 2)
    for (index, value) in values.enumerated() {
        let barX = x + 48 + CGFloat(index * 2) * barWidth
        let barH = (height - 80) * value
        roundedRect(CGRect(x: barX, y: y + height - 33 - barH, width: barWidth, height: barH), radius: 7, fill: accent.withAlphaComponent(index == 5 ? 0.95 : 0.46))
    }
}

func drawMap(x: CGFloat, y: CGFloat, width: CGFloat, height: CGFloat, accent: NSColor) {
    roundedRect(CGRect(x: x, y: y, width: width, height: height), radius: 18, fill: color(0xEAF2ED), stroke: color(0xDDE8E0))
    let roads = color(0xFFFFFF, alpha: 0.9)
    drawLine([(x + 12, y + height * 0.27), (x + width * 0.4, y + height * 0.35), (x + width * 0.72, y + height * 0.16), (x + width - 12, y + height * 0.3)], color: roads, width: 18)
    drawLine([(x + 12, y + height * 0.72), (x + width * 0.37, y + height * 0.63), (x + width * 0.62, y + height * 0.82), (x + width - 12, y + height * 0.68)], color: roads, width: 16)
    drawLine([(x + width * 0.27, y + 8), (x + width * 0.34, y + height * 0.42), (x + width * 0.2, y + height - 8)], color: roads, width: 14)
    drawLine([(x + width * 0.7, y + 8), (x + width * 0.65, y + height * 0.46), (x + width * 0.79, y + height - 8)], color: roads, width: 15)
    drawCircle(x + width * 0.45, y + height * 0.42, 30, accent)
    drawCircle(x + width * 0.45 + 10, y + height * 0.42 + 10, 10, color(0xFFFFFF))
    drawCircle(x + width * 0.76, y + height * 0.58, 20, color(0x38895F))
    drawCircle(x + width * 0.76 + 7, y + height * 0.58 + 7, 6, color(0xFFFFFF))
}

func drawSearchBar(x: CGFloat, y: CGFloat, width: CGFloat, placeholder: String) {
    roundedRect(CGRect(x: x, y: y, width: width, height: 58), radius: 14, fill: color(0xF7FAF8), stroke: color(0xDFE8E1))
    drawCircle(x + 18, y + 18, 20, color(0xDCEBE1))
    drawText("⌕", in: CGRect(x: x + 18, y: y + 17, width: 20, height: 25), size: 18, color: color(0x286D4F), weight: .bold, alignment: .center)
    drawText(placeholder, in: CGRect(x: x + 54, y: y + 17, width: width - 70, height: 25), size: 15, color: color(0x718078))
}

func drawStoreCard(x: CGFloat, y: CGFloat, title: String, sub: String, accent: NSColor) {
    roundedRect(CGRect(x: x, y: y, width: 830, height: 108), radius: 17, fill: color(0xFFFFFF), stroke: color(0xE4ECE6))
    roundedRect(CGRect(x: x + 18, y: y + 20, width: 58, height: 58), radius: 15, fill: accent.withAlphaComponent(0.18))
    drawText("＋", in: CGRect(x: x + 18, y: y + 32, width: 58, height: 32), size: 22, color: accent, weight: .bold, alignment: .center)
    drawText(title, in: CGRect(x: x + 96, y: y + 19, width: 450, height: 28), size: 17, color: color(0x263B30), weight: .bold)
    drawText(sub, in: CGRect(x: x + 96, y: y + 53, width: 630, height: 24), size: 13, color: color(0x718078))
}

func drawField(_ title: String, x: CGFloat, y: CGFloat, width: CGFloat) {
    drawText(title, in: CGRect(x: x, y: y, width: width, height: 23), size: 13, color: color(0x718078), weight: .bold)
    roundedRect(CGRect(x: x, y: y + 28, width: width, height: 48), radius: 12, fill: color(0xFFFFFF), stroke: color(0xE1E9E3))
    roundedRect(CGRect(x: x + 14, y: y + 47, width: width * 0.52, height: 6), radius: 3, fill: color(0xDCE5DF))
}

func drawTaskCard(_ title: String, _ detail: String, x: CGFloat, y: CGFloat, accent: NSColor) {
    roundedRect(CGRect(x: x, y: y, width: 255, height: 145), radius: 18, fill: color(0xFFFFFF), stroke: color(0xE4ECE6))
    drawCircle(x + 19, y + 18, 38, accent.withAlphaComponent(0.17))
    drawCircle(x + 31, y + 30, 14, accent)
    drawText(title, in: CGRect(x: x + 18, y: y + 70, width: 220, height: 30), size: 17, color: color(0x263B30), weight: .bold)
    drawText(detail, in: CGRect(x: x + 18, y: y + 105, width: 222, height: 24), size: 12, color: color(0x718078))
}

func drawCalendarCard(x: CGFloat, y: CGFloat, width: CGFloat, height: CGFloat, accent: NSColor) {
    roundedRect(CGRect(x: x, y: y, width: width, height: height), radius: 18, fill: color(0xFFFFFF), stroke: color(0xE4ECE6))
    drawText("ACTIVITY CALENDAR", in: CGRect(x: x + 19, y: y + 20, width: width - 38, height: 24), size: 12, color: color(0x718078), weight: .bold)
    for row in 0..<4 {
        for col in 0..<5 {
            let d = 27.0
            let dx = x + 24 + CGFloat(col) * 48
            let dy = y + 70 + CGFloat(row) * 51
            drawCircle(dx, dy, d, (row + col) % 4 == 0 ? accent.withAlphaComponent(0.5) : color(0xEDF2EE))
        }
    }
}

func drawPrivacyList(x: CGFloat, y: CGFloat, width: CGFloat, accent: NSColor) {
    roundedRect(CGRect(x: x, y: y, width: width, height: 156), radius: 18, fill: color(0xFFFFFF), stroke: color(0xE4ECE6))
    let labels = ["Export customer data", "Verify and record requests", "Review anonymization history"]
    for (index, label) in labels.enumerated() {
        let yy = y + 21 + CGFloat(index) * 43
        drawCircle(x + 20, yy, 20, accent.withAlphaComponent(0.18))
        drawText("✓", in: CGRect(x: x + 20, y: yy + 2, width: 20, height: 17), size: 12, color: color(0x286D4F), weight: .bold, alignment: .center)
        drawText(label, in: CGRect(x: x + 56, y: yy + 1, width: width - 80, height: 25), size: 14, color: color(0x34483D), weight: .bold)
    }
}

func drawRoleCard(_ title: String, _ detail: String, x: CGFloat, y: CGFloat, accent: NSColor) {
    roundedRect(CGRect(x: x, y: y, width: 405, height: 230), radius: 20, fill: color(0xFFFFFF), stroke: color(0xE4ECE6))
    drawCircle(x + 24, y + 24, 50, accent.withAlphaComponent(0.18))
    drawText("✓", in: CGRect(x: x + 24, y: y + 36, width: 50, height: 30), size: 22, color: accent, weight: .bold, alignment: .center)
    drawText(title, in: CGRect(x: x + 24, y: y + 100, width: 350, height: 34), size: 20, color: color(0x263B30), weight: .bold)
    drawText(detail, in: CGRect(x: x + 24, y: y + 148, width: 350, height: 55), size: 14, color: color(0x718078))
}

func drawPaletteRow(x: CGFloat, y: CGFloat, accent: NSColor) {
    drawText("LIGHT / DARK · COLOR PALETTES", in: CGRect(x: x, y: y, width: 500, height: 24), size: 13, color: color(0x718078), weight: .bold)
    let colors = [color(0x41865D), color(0x3283A8), color(0xA64E77), color(0xAD7428)]
    for (index, swatch) in colors.enumerated() {
        roundedRect(CGRect(x: x + CGFloat(index) * 82, y: y + 42, width: 62, height: 62), radius: 18, fill: swatch)
    }
    drawTag("RESPONSIVE WEB", x: x + 400, y: y + 45, width: 270, accent: accent)
}

func drawScene(_ scene: DemoScene, index: Int, progress: Double, globalProgress: Double, pixelBuffer: CVPixelBuffer) throws {
    CVPixelBufferLockBaseAddress(pixelBuffer, [])
    defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, []) }
    guard let address = CVPixelBufferGetBaseAddress(pixelBuffer) else {
        throw NSError(domain: "DemoVideo", code: 2, userInfo: [NSLocalizedDescriptionKey: "Could not access a video frame buffer."])
    }
    guard let context = CGContext(
        data: address,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: CVPixelBufferGetBytesPerRow(pixelBuffer),
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
    ) else {
        throw NSError(domain: "DemoVideo", code: 3, userInfo: [NSLocalizedDescriptionKey: "Could not create a graphics context for a video frame."])
    }

    context.translateBy(x: 0, y: CGFloat(height))
    context.scaleBy(x: 1, y: -1)
    let graphics = NSGraphicsContext(cgContext: context, flipped: true)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = graphics
    defer {
        NSGraphicsContext.restoreGraphicsState()
        NSGraphicsContext.current = nil
    }

    let bounds = CGRect(x: 0, y: 0, width: width, height: height)
    color(0x101916).setFill()
    NSBezierPath(rect: bounds).fill()
    drawCircle(760, -160, 620, scene.accent.withAlphaComponent(0.09))
    drawCircle(-300, 1120, 620, color(0x2B8960, alpha: 0.07))

    let fade = min(1, progress * 18 + 0.08)
    context.saveGState()
    context.setAlpha(fade)
    let slide = CGFloat((1 - fade) * 38)

    roundedRect(CGRect(x: 72 + slide, y: 62, width: 54, height: 54), radius: 16, fill: color(0x203D2E))
    drawText("V", in: CGRect(x: 72 + slide, y: 73, width: 54, height: 40), size: 30, color: color(0x92E5B2), weight: .bold, alignment: .center)
    drawText("VENKATESWARA", in: CGRect(x: 145 + slide, y: 63, width: 300, height: 28), size: 18, color: color(0xF2F7F3), weight: .bold)
    drawText("MEDICAL STORE", in: CGRect(x: 145 + slide, y: 91, width: 250, height: 22), size: 12, color: color(0xAABBB0), weight: .bold)
    drawTag("PRODUCT WALKTHROUGH", x: 694, y: 69, width: 314, accent: scene.accent)

    drawText(scene.kicker, in: CGRect(x: 76 + slide, y: 232, width: 880, height: 30), size: 16, color: scene.accent, weight: .bold)
    drawText(scene.title, in: CGRect(x: 72 + slide, y: 276, width: 930, height: 206), size: 64, color: color(0xF3F7F3), weight: .bold, lineSpacing: 0)
    drawMockWindow(scene, progress: progress)

    roundedRect(CGRect(x: 72, y: 1390, width: 936, height: 350), radius: 26, fill: color(0x1B2923), stroke: color(0x30443A), lineWidth: 1.5)
    drawText("THE WALKTHROUGH", in: CGRect(x: 104, y: 1422, width: 400, height: 22), size: 12, color: color(0x9FB1A5), weight: .bold)
    drawText(scene.narration, in: CGRect(x: 104, y: 1464, width: 868, height: 245), size: 25, color: color(0xF2F6F2), lineSpacing: 8)

    drawText("DEMO BUILD · SYNTHETIC VISUALS · NOT A LIVE PHARMACY SERVICE", in: CGRect(x: 76, y: 1780, width: 850, height: 25), size: 12, color: color(0x9AABA0), weight: .bold)
    roundedRect(CGRect(x: 76, y: 1840, width: 928, height: 8), radius: 4, fill: color(0x28372F))
    roundedRect(CGRect(x: 76, y: 1840, width: max(8, 928 * CGFloat(globalProgress)), height: 8), radius: 4, fill: scene.accent)
    drawText(String(format: "%02d", index + 1), in: CGRect(x: 936, y: 1780, width: 68, height: 24), size: 14, color: scene.accent, weight: .bold, alignment: .right)
    context.restoreGState()
}

func renderSilentVideo(timings: [SceneTiming], audioURLs: [URL], output: URL) throws {
    let silentURL = tempFolder.appendingPathComponent("silent-video.mov")
    print("Rendering \(timings.count) scenes...")
    let writer = try AVAssetWriter(outputURL: silentURL, fileType: .mov)
    let settings: [String: Any] = [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: width,
        AVVideoHeightKey: height,
        AVVideoCompressionPropertiesKey: [
            AVVideoAverageBitRateKey: 5_000_000,
            AVVideoExpectedSourceFrameRateKey: framesPerSecond,
            AVVideoMaxKeyFrameIntervalKey: framesPerSecond,
        ],
    ]
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
    input.expectsMediaDataInRealTime = false
    let pixelAttributes: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: width,
        kCVPixelBufferHeightKey as String: height,
        kCVPixelBufferCGImageCompatibilityKey as String: true,
        kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
    ]
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: pixelAttributes)
    guard writer.canAdd(input) else {
        throw NSError(domain: "DemoVideo", code: 4, userInfo: [NSLocalizedDescriptionKey: "The H.264 video writer cannot accept its video track."])
    }
    writer.add(input)
    guard writer.startWriting() else {
        throw writer.error ?? NSError(domain: "DemoVideo", code: 5, userInfo: [NSLocalizedDescriptionKey: "Could not start the video writer."])
    }
    writer.startSession(atSourceTime: .zero)

    let totalDuration = timings.reduce(0) { $0 + $1.videoDuration }
    let totalFrames = Int(ceil(totalDuration * Double(framesPerSecond)))
    var frame = 0
    for (sceneIndex, scene) in scenes.enumerated() {
        let timing = timings[sceneIndex]
        let sceneFrames = Int(ceil(timing.videoDuration * Double(framesPerSecond)))
        for sceneFrame in 0..<sceneFrames {
            while !input.isReadyForMoreMediaData {
                Thread.sleep(forTimeInterval: 0.002)
            }
            guard let pool = adaptor.pixelBufferPool else {
                throw NSError(domain: "DemoVideo", code: 6, userInfo: [NSLocalizedDescriptionKey: "The video writer did not create a pixel buffer pool."])
            }
            var optionalBuffer: CVPixelBuffer?
            let status = CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, pool, &optionalBuffer)
            guard status == kCVReturnSuccess, let buffer = optionalBuffer else {
                throw NSError(domain: "DemoVideo", code: Int(status), userInfo: [NSLocalizedDescriptionKey: "Could not allocate a video frame."])
            }
            let progress = min(1, Double(sceneFrame) / max(1, Double(sceneFrames)))
            let globalProgress = Double(frame) / Double(totalFrames)
            try drawScene(scene, index: sceneIndex, progress: progress, globalProgress: globalProgress, pixelBuffer: buffer)
            let time = CMTime(value: CMTimeValue(frame), timescale: CMTimeScale(framesPerSecond))
            guard adaptor.append(buffer, withPresentationTime: time) else {
                throw writer.error ?? NSError(domain: "DemoVideo", code: 7, userInfo: [NSLocalizedDescriptionKey: "Could not append a video frame."])
            }
            frame += 1
        }
    }
    input.markAsFinished()
    print("Finalizing picture track...")
    let finish = DispatchSemaphore(value: 0)
    writer.finishWriting { finish.signal() }
    finish.wait()
    guard writer.status == .completed else {
        throw writer.error ?? NSError(domain: "DemoVideo", code: 8, userInfo: [NSLocalizedDescriptionKey: "The silent video could not be finalized."])
    }

    let composition = AVMutableComposition()
    print("Adding narration...")
    let videoAsset = AVURLAsset(url: silentURL)
    guard
        let sourceVideo = videoAsset.tracks(withMediaType: .video).first,
        let videoTrack = composition.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)
    else {
        throw NSError(domain: "DemoVideo", code: 9, userInfo: [NSLocalizedDescriptionKey: "Could not assemble the rendered video track."])
    }
    let videoRange = sourceVideo.timeRange
    print("Source video timing: start=\(videoRange.start.seconds), duration=\(videoRange.duration.seconds)")
    try videoTrack.insertTimeRange(videoRange, of: sourceVideo, at: .zero)
    print("Picture track duration: \(videoRange.duration.seconds)s")
    guard let narrationTrack = composition.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) else {
        throw NSError(domain: "DemoVideo", code: 10, userInfo: [NSLocalizedDescriptionKey: "Could not assemble the narration track."])
    }
    var audioCursor = CMTime.zero
    for (index, audioURL) in audioURLs.enumerated() {
        let asset = AVURLAsset(url: audioURL)
        guard let sourceAudio = asset.tracks(withMediaType: .audio).first else {
            throw NSError(domain: "DemoVideo", code: 11, userInfo: [NSLocalizedDescriptionKey: "A narration segment contains no audio track."])
        }
        let duration = asset.duration
        try narrationTrack.insertTimeRange(CMTimeRange(start: .zero, duration: duration), of: sourceAudio, at: audioCursor)
        print("Added narration \(index + 1)/\(audioURLs.count) (\(duration.seconds)s)")
        audioCursor = audioCursor + duration + CMTime(seconds: interScenePause, preferredTimescale: 44_100)
    }

    try? FileManager.default.removeItem(at: output)
    guard let exporter = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetHighestQuality) else {
        throw NSError(domain: "DemoVideo", code: 12, userInfo: [NSLocalizedDescriptionKey: "Could not create the MP4 export session."])
    }
    exporter.outputURL = output
    exporter.outputFileType = .mp4
    exporter.shouldOptimizeForNetworkUse = true
    print("Exporting MP4...")
    let exportFinished = DispatchSemaphore(value: 0)
    exporter.exportAsynchronously { exportFinished.signal() }
    exportFinished.wait()
    guard exporter.status == .completed else {
        throw exporter.error ?? NSError(domain: "DemoVideo", code: 13, userInfo: [NSLocalizedDescriptionKey: "The MP4 export did not complete."])
    }
}

func writeSubtitles(timings: [SceneTiming], output: URL) throws {
    var cursor = 0.0
    var entries: [String] = []
    for (index, timing) in timings.enumerated() {
        let end = cursor + timing.voiceDuration
        entries.append("\(index + 1)\n\(formatTimestamp(cursor)) --> \(formatTimestamp(end))\n\(scenes[index].narration)")
        cursor += timing.videoDuration
    }
    try entries.joined(separator: "\n\n").write(to: output, atomically: true, encoding: .utf8)
}

do {
    try FileManager.default.createDirectory(at: outputFolder, withIntermediateDirectories: true)
    try FileManager.default.createDirectory(at: tempFolder, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: tempFolder) }

    var audioURLs: [URL] = []
    var timings: [SceneTiming] = []
    var cursor = 0.0
    for (index, scene) in scenes.enumerated() {
        let audioURL = tempFolder.appendingPathComponent(String(format: "narration-%02d.aiff", index + 1))
        try runSay(text: scene.narration, output: audioURL)
        let audio = try AVAudioFile(forReading: audioURL)
        let voiceDuration = Double(audio.length) / audio.fileFormat.sampleRate
        let videoDuration = voiceDuration + interScenePause
        audioURLs.append(audioURL)
        timings.append(SceneTiming(voiceDuration: voiceDuration, videoDuration: videoDuration))
        cursor += videoDuration
    }

    try renderSilentVideo(timings: timings, audioURLs: audioURLs, output: outputURL)
    try writeSubtitles(timings: timings, output: subtitlesURL)
    print("Created \(outputURL.path)")
    print("Created \(subtitlesURL.path)")
    print(String(format: "Duration: %.1f seconds · 1080×1920 · H.264 + local English voiceover", cursor))
} catch {
    let details = error as NSError
    fputs("Demo video generation failed: \(details.domain) \(details.code) \(details.userInfo)\n", stderr)
    exit(EXIT_FAILURE)
}
