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
        kicker: "STEP-BY-STEP GUIDE",
        title: "Find a pharmacy near you",
        narration: "Need to find a medicine nearby? This guide shows you how to look for a pharmacy, send a request, and check the reply. Then we will show the pages shop owners and staff use each day.",
        visual: .hero,
        accent: NSColor(hex: 0x68D8A5)
    ),
    DemoScene(
        kicker: "FEATURES THAT SET IT APART",
        title: "Search, request, and follow up",
        narration: "A useful difference is that the journey does not stop at search. Customers can ask a pharmacy to check an item, chat with the shop, and follow the reply. The pharmacy manages its own listings and stock. Owners choose staff access. Optional AI only helps with listed items and store questions, never treatment.",
        visual: .requests,
        accent: NSColor(hex: 0x68D8A5)
    ),
    DemoScene(
        kicker: "CUSTOMER · CHOOSE A PLACE",
        title: "First, choose your area",
        narration: "Tap your current location, choose a point on the map, or type your town or area. Nearby search looks for local pharmacies within about twenty-five kilometres. If location does not work, type your area instead.",
        visual: .location,
        accent: NSColor(hex: 0x69D6DF)
    ),
    DemoScene(
        kicker: "CUSTOMER · SEARCH",
        title: "Type the medicine name",
        narration: "Type the name in the search box. Suggestions come from items local pharmacies show in the app. Tap the name you mean. A spelling suggestion only helps with typing. It does not mean a different medicine is a replacement.",
        visual: .catalog,
        accent: NSColor(hex: 0xA6A1FF)
    ),
    DemoScene(
        kicker: "CUSTOMER · OPTIONAL AI HELP",
        title: "Help with searching, not treatment",
        narration: "If you switch it on, the AI computer helper can match your words to medicines a pharmacy shows, or answer basic store questions. It cannot tell you what medicine to take, suggest a replacement, or give a dose.",
        visual: .intelligence,
        accent: NSColor(hex: 0x69D6DF)
    ),
    DemoScene(
        kicker: "CUSTOMER · PHARMACIES",
        title: "Look at nearby pharmacies",
        narration: "The list shows local pharmacies that use the app and the items they show. Open a pharmacy to see its details, prices, and contact options. Items can sell out, so ask the pharmacy to confirm the exact name, strength, and price.",
        visual: .requests,
        accent: NSColor(hex: 0xFFC66D)
    ),
    DemoScene(
        kicker: "CUSTOMER · SEND A REQUEST",
        title: "Ask the pharmacy to check",
        narration: "Choose a pharmacy, choose an item and how many you need, then sign in to send your request. Add the contact or address details the form asks for, and agree before sharing them. You can look around without an account, but need one to send a request. The pharmacy checks the item and price before saying yes.",
        visual: .profile,
        accent: NSColor(hex: 0x68D8A5)
    ),
    DemoScene(
        kicker: "CUSTOMER · ITEM NOT LISTED?",
        title: "Ask if it can be found",
        narration: "Cannot find an item? Ask a pharmacy to look for it. Type the name and how many you need. You may add a picture of your search. The pharmacy must check if it can get the item. Sending this request does not mean it is available.",
        visual: .operations,
        accent: NSColor(hex: 0x69D6DF)
    ),
    DemoScene(
        kicker: "CUSTOMER · REQUEST STATUS",
        title: "See what happens next",
        narration: "Sign in and open Your Requests to see the pharmacy's updates. Open a request for more details. If the pharmacy makes a bill, you can download it here. The app does not take online payment, hold items, or arrange delivery.",
        visual: .privacy,
        accent: NSColor(hex: 0xA6A1FF)
    ),
    DemoScene(
        kicker: "CUSTOMER · ACCOUNT AND CHAT",
        title: "Ask the store a question",
        narration: "Create an account with your email and check your email to finish signing up. If you forget your password, use Forgot Password. Then you can message a pharmacy about items, price, or shop details. Some basic questions may get an automatic reply. Chat is not for health advice.",
        visual: .catalog,
        accent: NSColor(hex: 0x69D6DF)
    ),
    DemoScene(
        kicker: "STORE · OVERVIEW",
        title: "Start at the home page",
        narration: "The store owner and staff sign in to reach Overview, the shop's home page. It puts today's recorded sales, items in stock, and items needing attention in one place. Tap a number or button to open the page for that job.",
        visual: .hero,
        accent: NSColor(hex: 0x68D8A5)
    ),
    DemoScene(
        kicker: "STORE · PROFILE",
        title: "Show customers your shop",
        narration: "Profile is the shop's page that customers can see. The owner can change the shop name, address, phone, area, and map location. Customers use these details to find and contact the pharmacy.",
        visual: .profile,
        accent: NSColor(hex: 0x69D6DF)
    ),
    DemoScene(
        kicker: "STORE · INVENTORY",
        title: "Keep medicine details current",
        narration: "Inventory is the shop's medicine list. Add or change the name, brand, price, number of items, and expiry date. Choose which items customers can see. The owner can add medicine label information for review. Out of Stock shows items with none left.",
        visual: .catalog,
        accent: NSColor(hex: 0xA6A1FF)
    ),
    DemoScene(
        kicker: "STORE · SALES AND PURCHASES",
        title: "Record what comes and goes",
        narration: "In Sales, record what the shop sells. In Purchases, record new items the shop receives. This helps keep the shelf count right. Bills lets the owner find a past sale and print a receipt. Staff cannot open the owner's bills.",
        visual: .operations,
        accent: NSColor(hex: 0xFFC66D)
    ),
    DemoScene(
        kicker: "STORE · CALENDAR AND REPORTS",
        title: "Review work by date",
        narration: "Calendar shows shop activity by day. Reports compare sales and purchases over time. Notifications show reminders and updates. Use these pages to look back at the shop's work. They cannot promise what will sell tomorrow.",
        visual: .reports,
        accent: NSColor(hex: 0x68D8A5)
    ),
    DemoScene(
        kicker: "STORE · ONLINE ORDERS",
        title: "Review each customer request",
        narration: "Online Orders is where customer requests arrive. Find a request, open it, and update its status after checking it. Confirm only after checking the item and price. A pharmacist must review medicines that need a doctor's prescription.",
        visual: .orderDesk,
        accent: NSColor(hex: 0x69D6DF)
    ),
    DemoScene(
        kicker: "STORE · CHAT AND CUSTOMER HISTORY",
        title: "Help customers with care",
        narration: "Customer Chat is where the shop answers messages. A basic automatic reply may help with listed items and prices. Customer History helps the owner find an old sale, but only when the customer agreed to save their details. It is not a health record.",
        visual: .privacy,
        accent: NSColor(hex: 0xA6A1FF)
    ),
    DemoScene(
        kicker: "STORE · TEAM ACCESS",
        title: "Give each worker the right access",
        narration: "The owner can invite a worker and choose which pages they may use. A worker may be allowed to check items or record some sales. Only the owner can open bills, customer history, reports, privacy tools, and team settings.",
        visual: .team,
        accent: NSColor(hex: 0xFFC66D)
    ),
    DemoScene(
        kicker: "STORE · NOTES AND CONNECTIONS",
        title: "Save ideas for later",
        narration: "New Medicines is a place to save product names to look at later. Connections opens supplier websites or searches, but does not check live stock or place an order. You can change the screen between light and dark and pick a colour theme.",
        visual: .connections,
        accent: NSColor(hex: 0x68D8A5)
    ),
    DemoScene(
        kicker: "STORE · INSIGHTS AND PRIVACY",
        title: "Notice things. Protect details.",
        narration: "AI Insights shows shop reminders, such as items running low or nearing expiry. It does not choose medicines or give health advice. Privacy and Data lets the owner download customer information, handle checked requests to delete it, and review a history of changes. Save contact details only with the customer's agreement.",
        visual: .intelligence,
        accent: NSColor(hex: 0x69D6DF)
    ),
    DemoScene(
        kicker: "A NOTE FOR EVERYONE",
        title: "The pharmacist makes the decision",
        narration: "This app helps people find a pharmacy and helps a shop organize its work. It does not tell you how to treat an illness, take online payment, or arrange delivery. Always ask the pharmacy to confirm the exact medicine, price, and whether a doctor's prescription is needed.",
        visual: .launch,
        accent: NSColor(hex: 0xFFC66D)
    ),
]
let scenes = isPreview ? Array(allScenes.prefix(2)) : allScenes

let isLandscape = CommandLine.arguments.contains("--landscape")
let width = isLandscape ? 1920 : 1080
let height = isLandscape ? 1080 : 1920
let framesPerSecond = 30
let interScenePause = 0.55
let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let outputFolder = root.appendingPathComponent("public/demo", isDirectory: true)
let outputBasename = isPreview
    ? (isLandscape ? "preview-laptop" : "preview")
    : (isLandscape ? "venkateswara-pharmacy-platform-demo-laptop" : "venkateswara-pharmacy-platform-demo")
let outputURL = outputFolder.appendingPathComponent("\(outputBasename).mp4")
let subtitlesURL = outputFolder.appendingPathComponent("\(outputBasename).srt")
let webVTTURL = outputFolder.appendingPathComponent("\(outputBasename).vtt")
let tempFolder = FileManager.default.temporaryDirectory.appendingPathComponent("venkateswara-demo-\(UUID().uuidString)", isDirectory: true)

func runSay(text: String, output: URL) throws {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/usr/bin/say")
    process.arguments = ["-v", "Aman", "-r", "145", "-o", output.path, text]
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

    drawCircle(x + 32, y + 28 + offset, 40, color(0xF7EDF2))
    drawText("V", in: CGRect(x: x + 32, y: y + 34 + offset, width: 40, height: 30), size: 22, color: color(0x9C4C70), weight: .bold, alignment: .center)
    drawText("VENKATESWARA", in: CGRect(x: x + 86, y: y + 26 + offset, width: 250, height: 24), size: 16, color: color(0x3B2934), weight: .bold)
    let workspaceTitle = scene.kicker.hasPrefix("CUSTOMER") || scene.kicker.hasPrefix("STEP") || scene.kicker.hasPrefix("FEATURES")
        ? "CUSTOMER PHARMACY SEARCH"
        : "STORE OWNER WORKSPACE"
    drawText(workspaceTitle, in: CGRect(x: x + 86, y: y + 49 + offset, width: 280, height: 19), size: 11, color: color(0x806578), weight: .bold)
    drawCircle(x + w - 105, y + 30 + offset, 14, color(0xF7EDF2))
    drawCircle(x + w - 70, y + 30 + offset, 14, color(0xF7EDF2))
    drawCircle(x + w - 39, y + 25 + offset, 38, scene.accent.withAlphaComponent(0.24))

    drawLine([(x + 30, y + 88 + offset), (x + w - 30, y + 88 + offset)], color: color(0xE7ECE8), width: 1)
    let ix = x + 34
    let iy = y + 117 + offset

    switch scene.visual {
    case .hero:
        let isStoreOverview = scene.kicker.hasPrefix("STORE")
        drawText(isStoreOverview ? "Today's shop overview" : "Medicine for your area", in: CGRect(x: ix, y: iy, width: 700, height: 46), size: 26, color: color(0x253B30), weight: .bold)
        drawText(isStoreOverview ? "A clear view of the work that needs attention." : "Find a pharmacy, one step at a time.", in: CGRect(x: ix, y: iy + 44, width: 650, height: 28), size: 16, color: color(0x77847C))
        drawMetric("SALES", "Today", x: ix, y: iy + 98, accent: color(0x68A982))
        drawMetric("IN STOCK", "Inventory", x: ix + 270, y: iy + 98, accent: color(0x56A8C7))
        drawMetric("TO REVIEW", "Reminders", x: ix + 540, y: iy + 98, accent: color(0xD29A55))
        drawChart(x: ix, y: iy + 275, width: 830, height: 155, accent: scene.accent)
    case .location:
        drawText("Choose an area to explore", in: CGRect(x: ix, y: iy, width: 600, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawTag("CURRENT LOCATION", x: ix, y: iy + 53, width: 224, accent: color(0xA65378))
        drawTag("CITY OR LOCALITY", x: ix + 245, y: iy + 53, width: 220, accent: color(0x8B5470))
        drawMap(x: ix, y: iy + 118, width: 830, height: 300, accent: scene.accent)
    case .catalog:
        if scene.kicker.contains("INVENTORY") {
            drawText("Medicine stock and public listings", in: CGRect(x: ix, y: iy, width: 760, height: 35), size: 23, color: color(0x253B30), weight: .bold)
            drawStoreCard(x: ix, y: iy + 62, title: "Medicine · price · quantity", sub: "Edit details and check expiry dates", accent: scene.accent)
            drawStoreCard(x: ix, y: iy + 188, title: "Available to customers", sub: "Owner chooses which items are listed", accent: color(0x69A482))
            drawStoreCard(x: ix, y: iy + 314, title: "Out of stock", sub: "Find items that need attention", accent: color(0xD29A55))
        } else if scene.kicker.contains("ACCOUNT AND CHAT") {
            drawText("Ask the pharmacy", in: CGRect(x: ix, y: iy, width: 700, height: 35), size: 23, color: color(0x253B30), weight: .bold)
            roundedRect(CGRect(x: ix, y: iy + 60, width: 590, height: 82), radius: 18, fill: color(0xE8F3EC))
            drawText("Is this item listed?", in: CGRect(x: ix + 24, y: iy + 82, width: 530, height: 35), size: 18, color: color(0x34483D))
            roundedRect(CGRect(x: ix + 220, y: iy + 170, width: 610, height: 100), radius: 18, fill: color(0xF0ECFA))
            drawText("The pharmacy can confirm the listed price and availability.", in: CGRect(x: ix + 244, y: iy + 194, width: 560, height: 60), size: 17, color: color(0x34483D))
            drawSearchBar(x: ix, y: iy + 310, width: 830, placeholder: "Write a store question")
        } else {
            drawText("Find a listed medicine", in: CGRect(x: ix, y: iy, width: 700, height: 35), size: 23, color: color(0x253B30), weight: .bold)
            drawSearchBar(x: ix, y: iy + 54, width: 830, placeholder: "Type a medicine name")
            drawStoreCard(x: ix, y: iy + 128, title: "Suggested listed item", sub: "Check the exact name and strength", accent: scene.accent)
            drawStoreCard(x: ix, y: iy + 258, title: "Optional spelling help", sub: "Not a medicine replacement", accent: color(0x69A482))
        }
    case .requests:
        drawText("Pharmacies near your chosen area", in: CGRect(x: ix, y: iy, width: 760, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawStoreCard(x: ix, y: iy + 62, title: "Nearby pharmacy", sub: "Listed item · price · contact details", accent: scene.accent)
        drawStoreCard(x: ix, y: iy + 188, title: "Another nearby pharmacy", sub: "Ask the store to confirm availability", accent: color(0x8B5470))
        drawTag("CHOOSE A PHARMACY", x: ix + 270, y: iy + 332, width: 280, accent: color(0xA65378))
    case .profile:
        if scene.kicker.hasPrefix("CUSTOMER") {
            drawText("Request this item from one pharmacy", in: CGRect(x: ix, y: iy, width: 760, height: 35), size: 23, color: color(0x253B30), weight: .bold)
            drawField("Choose item and quantity", x: ix, y: iy + 54, width: 430)
            drawField("Sign in to send your request", x: ix, y: iy + 142, width: 430)
            drawField("Add a note for the pharmacy", x: ix, y: iy + 230, width: 430)
            drawTag("THE STORE MUST CONFIRM", x: ix, y: iy + 338, width: 300, accent: color(0xA16A28))
            drawMap(x: ix + 490, y: iy + 57, width: 320, height: 325, accent: scene.accent)
        } else {
            drawText("Public store profile", in: CGRect(x: ix, y: iy, width: 600, height: 35), size: 23, color: color(0x253B30), weight: .bold)
            drawField("Shop name", x: ix, y: iy + 65, width: 430)
            drawField("City or locality", x: ix, y: iy + 150, width: 430)
            drawField("Customer contact", x: ix, y: iy + 235, width: 430)
            drawTag("PUBLIC LISTING", x: ix, y: iy + 335, width: 225, accent: color(0xA65378))
            drawMap(x: ix + 490, y: iy + 57, width: 320, height: 325, accent: scene.accent)
        }
    case .operations:
        if scene.kicker.hasPrefix("CUSTOMER") {
            drawText("Ask the pharmacy to look for an item", in: CGRect(x: ix, y: iy, width: 780, height: 35), size: 23, color: color(0x253B30), weight: .bold)
            drawTaskCard("Name", "What are you looking for?", x: ix, y: iy + 75, accent: color(0x56A8C7))
            drawTaskCard("Quantity", "How many do you need?", x: ix + 278, y: iy + 75, accent: color(0x8B5470))
            drawTaskCard("Picture", "Optional search screenshot", x: ix + 556, y: iy + 75, accent: color(0xB97796))
            drawTag("THE PHARMACY CHECKS FIRST", x: ix + 270, y: iy + 310, width: 330, accent: scene.accent)
        } else {
            drawText("Daily records keep stock in view", in: CGRect(x: ix, y: iy, width: 780, height: 35), size: 23, color: color(0x253B30), weight: .bold)
            drawTaskCard("Sales", "Record items sold", x: ix, y: iy + 70, accent: color(0x56A8C7))
            drawTaskCard("Purchases", "Record stock received", x: ix + 278, y: iy + 70, accent: color(0x8B5470))
            drawTaskCard("Bills", "Find and print receipts", x: ix + 556, y: iy + 70, accent: color(0xB97796))
            drawChart(x: ix, y: iy + 270, width: 830, height: 160, accent: scene.accent)
        }
    case .reports:
        drawText("Activity at a glance", in: CGRect(x: ix, y: iy, width: 700, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawChart(x: ix, y: iy + 70, width: 505, height: 330, accent: scene.accent)
        drawCalendarCard(x: ix + 540, y: iy + 70, width: 290, height: 330, accent: color(0xA65378))
    case .privacy:
        if scene.kicker.hasPrefix("CUSTOMER") {
            drawText("Your requests and bill", in: CGRect(x: ix, y: iy, width: 700, height: 35), size: 23, color: color(0x253B30), weight: .bold)
            drawLine([(ix + 80, iy + 160), (ix + 415, iy + 160), (ix + 750, iy + 160)], color: color(0xDCE8DF), width: 8)
            let steps = [("1", "Sent"), ("2", "Store checks"), ("3", "Reply")]
            for (index, item) in steps.enumerated() {
                let cx = ix + 80 + CGFloat(index) * 335
                drawCircle(cx - 29, iy + 131, 58, scene.accent.withAlphaComponent(index == 1 ? 0.32 : 0.17))
                drawText(item.0, in: CGRect(x: cx - 18, y: iy + 147, width: 36, height: 25), size: 18, color: color(0x286D4F), weight: .bold, alignment: .center)
                drawText(item.1, in: CGRect(x: cx - 110, y: iy + 208, width: 220, height: 35), size: 16, color: color(0x34483D), weight: .bold, alignment: .center)
            }
            drawTag("DOWNLOAD A BILL IF THE STORE PREPARES ONE", x: ix + 100, y: iy + 300, width: 620, accent: color(0x39885F))
        } else {
            drawText("Customer chat and owner records", in: CGRect(x: ix, y: iy, width: 760, height: 35), size: 23, color: color(0x253B30), weight: .bold)
            drawTaskCard("Customer chat", "Store team answers messages", x: ix, y: iy + 70, accent: color(0x56A8C7))
            drawTaskCard("Customer history", "Owner-only, with consent", x: ix + 278, y: iy + 70, accent: color(0xA16BB1))
            drawPrivacyList(x: ix, y: iy + 240, width: 830, accent: scene.accent)
        }
    case .team:
        drawText("Owner-controlled staff access", in: CGRect(x: ix, y: iy, width: 760, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawRoleCard("Inventory access", "Overview · Inventory · Out of stock", x: ix, y: iy + 90, accent: color(0x56A8C7))
        drawRoleCard("Sales entry", "Current non-prescription items", x: ix + 440, y: iy + 90, accent: color(0x8B5470))
        drawTag("OWNER-ONLY DATA STAYS RESTRICTED", x: ix + 190, y: iy + 360, width: 450, accent: color(0xA16A28))
    case .orderDesk:
        drawText("A focused, local-only queue", in: CGRect(x: ix, y: iy, width: 700, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawMetric("NEEDS ACTION", "Requests", x: ix, y: iy + 70, accent: color(0xD29A55))
        drawMetric("PHARMACIST REVIEW", "Human check", x: ix + 278, y: iy + 70, accent: color(0xB96A74))
        drawMetric("OPEN 24+ HOURS", "Age signal", x: ix + 556, y: iy + 70, accent: color(0x56A8C7))
        drawSearchBar(x: ix, y: iy + 280, width: 530, placeholder: "Search and filter requests")
        drawTag("NO AI REQUESTS", x: ix + 570, y: iy + 280, width: 240, accent: color(0x39885F))
    case .intelligence:
        if scene.kicker.hasPrefix("CUSTOMER") {
            drawText("Optional help for searching", in: CGRect(x: ix, y: iy, width: 790, height: 35), size: 23, color: color(0x253B30), weight: .bold)
            drawRoleCard("You choose", "Turn search help on or off", x: ix, y: iy + 82, accent: color(0x56A8C7))
            drawRoleCard("Listed items only", "No replacement suggestions", x: ix + 440, y: iy + 82, accent: color(0x68A982))
            drawTag("NOT FOR DIAGNOSIS OR TREATMENT", x: ix + 145, y: iy + 355, width: 540, accent: color(0x805BBA))
        } else {
            drawText("Simple store reminders", in: CGRect(x: ix, y: iy, width: 790, height: 35), size: 23, color: color(0x253B30), weight: .bold)
            drawRoleCard("Low stock", "See items that may need checking", x: ix, y: iy + 82, accent: color(0x56A8C7))
            drawRoleCard("Expiry dates", "Review dates and product details", x: ix + 440, y: iy + 82, accent: color(0x68A982))
            drawTag("NO DIAGNOSIS · NO MEDICINE RECOMMENDATIONS", x: ix + 100, y: iy + 355, width: 630, accent: color(0x805BBA))
        }
    case .connections:
        drawText("Notes, supplier links, and display", in: CGRect(x: ix, y: iy, width: 790, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawTaskCard("New medicines", "Save ideas to review later", x: ix, y: iy + 80, accent: color(0x56A8C7))
        drawPaletteRow(x: ix, y: iy + 255, accent: scene.accent)
    case .launch:
        drawText("Before you act, check with the pharmacy", in: CGRect(x: ix, y: iy, width: 790, height: 35), size: 23, color: color(0x253B30), weight: .bold)
        drawTaskCard("Exact medicine", "Check name and strength", x: ix, y: iy + 80, accent: color(0x56A8C7))
        drawTaskCard("Price and stock", "Ask the pharmacy to confirm", x: ix + 278, y: iy + 80, accent: color(0xD29A55))
        drawTaskCard("Prescription", "Pharmacist reviews the request", x: ix + 556, y: iy + 80, accent: color(0xB96A74))
        drawTag("THE PHARMACIST MAKES THE DECISION", x: ix + 165, y: iy + 315, width: 500, accent: scene.accent)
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
    let colors = [color(0x4B8567), color(0x397AA0), color(0xA65378), color(0xB57B35)]
    for (index, swatch) in colors.enumerated() {
        roundedRect(
            CGRect(x: x + CGFloat(index) * 82, y: y + 42, width: 62, height: 62),
            radius: 18,
            fill: swatch,
            stroke: index == 2 ? color(0x57253F) : nil,
            lineWidth: 3
        )
    }
    drawTag("RESPONSIVE WEB", x: x + 400, y: y + 45, width: 270, accent: accent)
}

func drawGuideAvatar(x: CGFloat, y: CGFloat, size: CGFloat, progress: Double) {
    let skin = color(0xF1C5AD)
    let hair = color(0x372434)
    roundedRect(
        CGRect(x: x + size * 0.11, y: y + size * 0.68, width: size * 0.78, height: size * 0.34),
        radius: size * 0.2,
        fill: color(0xA65378)
    )
    drawCircle(x + size * 0.18, y + size * 0.04, size * 0.64, hair)
    drawCircle(x + size * 0.27, y + size * 0.18, size * 0.46, skin)
    drawCircle(x + size * 0.39, y + size * 0.39, size * 0.045, hair)
    drawCircle(x + size * 0.57, y + size * 0.39, size * 0.045, hair)
    drawLine(
        [(x + size * 0.47, y + size * 0.43), (x + size * 0.45, y + size * 0.52)],
        color: color(0xB47767),
        width: max(1.5, size * 0.012)
    )
    let mouthHeight = size * (0.025 + 0.055 * abs(sin(progress * .pi * 10)))
    color(0x8B3E5D).setFill()
    NSBezierPath(ovalIn: CGRect(x: x + size * 0.43, y: y + size * 0.56, width: size * 0.15, height: mouthHeight)).fill()
}

func drawLandscapeScene(
    _ scene: DemoScene,
    index: Int,
    progress: Double,
    globalProgress: Double,
    context: CGContext
) {
    let bounds = CGRect(x: 0, y: 0, width: width, height: height)
    NSGradient(starting: color(0x241824), ending: color(0x55283F))?.draw(in: bounds, angle: -45)
    drawCircle(1690, -230, 760, scene.accent.withAlphaComponent(0.16))
    drawCircle(-320, 800, 720, color(0xA65378, alpha: 0.13))

    let fade = min(1, progress * 18 + 0.08)
    context.saveGState()
    context.setAlpha(fade)
    let slide = CGFloat((1 - fade) * 24)

    roundedRect(CGRect(x: 76 + slide, y: 44, width: 58, height: 58), radius: 17, fill: color(0x5C2D49))
    drawText("V", in: CGRect(x: 76 + slide, y: 56, width: 58, height: 42), size: 31, color: color(0xF3C1D5), weight: .bold, alignment: .center)
    drawText("VENKATESWARA", in: CGRect(x: 151 + slide, y: 47, width: 310, height: 28), size: 19, color: color(0xFFF7FB), weight: .bold)
    drawText("MEDICAL STORE", in: CGRect(x: 151 + slide, y: 75, width: 260, height: 22), size: 13, color: color(0xD7B8C8), weight: .bold)
    drawTag("BERRY THEME · VOICE GUIDE", x: 1510, y: 55, width: 330, accent: color(0xF0B5CD))

    drawText(scene.kicker, in: CGRect(x: 78 + slide, y: 128, width: 1050, height: 30), size: 17, color: color(0xF0B5CD), weight: .bold)
    drawText(scene.title, in: CGRect(x: 76 + slide, y: 164, width: 1060, height: 78), size: 54, color: color(0xFFF7FB), weight: .bold, lineSpacing: 0)

    let applicationScene = DemoScene(
        kicker: scene.kicker,
        title: scene.title,
        narration: scene.narration,
        visual: scene.visual,
        accent: color(0xA65378)
    )
    context.saveGState()
    context.translateBy(x: 15, y: -440)
    context.scaleBy(x: 1, y: 1)
    drawMockWindow(applicationScene, progress: progress)
    context.restoreGState()

    roundedRect(CGRect(x: 1190, y: 250, width: 650, height: 640), radius: 38, fill: color(0x48263B), stroke: color(0xD77EA4, alpha: 0.6), lineWidth: 2)
    drawTag("YOUR FRIENDLY GUIDE", x: 1348, y: 279, width: 334, accent: color(0xF0B5CD))
    drawGuideAvatar(x: 1395, y: 355, size: 240, progress: progress)
    drawText(
        "Explaining each page, one step at a time.",
        in: CGRect(x: 1260, y: 647, width: 510, height: 92),
        size: 26,
        color: color(0xFFF7FB),
        weight: .bold,
        alignment: .center,
        lineSpacing: 6
    )
    drawText("Customer view  ·  Store view  ·  Safety first", in: CGRect(x: 1260, y: 769, width: 510, height: 30), size: 16, color: color(0xE1C5D2), alignment: .center)

    roundedRect(CGRect(x: 72, y: 918, width: 1776, height: 128), radius: 24, fill: color(0x321D2D), stroke: color(0xD77EA4, alpha: 0.55), lineWidth: 1.5)
    drawText("LISTEN · READ · FOLLOW EACH STEP", in: CGRect(x: 102, y: 934, width: 600, height: 20), size: 13, color: color(0xF0B5CD), weight: .bold)
    drawText(scene.narration, in: CGRect(x: 102, y: 964, width: 1715, height: 70), size: 24, color: color(0xFFF7FB), lineSpacing: 4)

    drawText("CUSTOMER AND STORE PAGES · EXPLAINED STEP BY STEP", in: CGRect(x: 76, y: 1052, width: 850, height: 20), size: 12, color: color(0xE1C5D2), weight: .bold)
    drawText(String(format: "%02d", index + 1), in: CGRect(x: 1770, y: 1050, width: 70, height: 22), size: 14, color: color(0xF0B5CD), weight: .bold, alignment: .right)
    roundedRect(CGRect(x: 76, y: 1078, width: 1768, height: 6), radius: 3, fill: color(0x5A3A4B))
    roundedRect(CGRect(x: 76, y: 1078, width: max(6, 1768 * CGFloat(globalProgress)), height: 6), radius: 3, fill: color(0xD77EA4))
    context.restoreGState()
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

    let themedScene = DemoScene(
        kicker: scene.kicker,
        title: scene.title,
        narration: scene.narration,
        visual: scene.visual,
        accent: color(0xD77EA4)
    )
    if isLandscape {
        drawLandscapeScene(themedScene, index: index, progress: progress, globalProgress: globalProgress, context: context)
        return
    }

    let bounds = CGRect(x: 0, y: 0, width: width, height: height)
    NSGradient(starting: color(0x241824), ending: color(0x55283F))?.draw(in: bounds, angle: -45)
    drawCircle(760, -160, 620, themedScene.accent.withAlphaComponent(0.16))
    drawCircle(-300, 1120, 620, color(0xA65378, alpha: 0.12))

    let fade = min(1, progress * 18 + 0.08)
    context.saveGState()
    context.setAlpha(fade)
    let slide = CGFloat((1 - fade) * 38)

    roundedRect(CGRect(x: 72 + slide, y: 62, width: 54, height: 54), radius: 16, fill: color(0x5C2D49))
    drawText("V", in: CGRect(x: 72 + slide, y: 73, width: 54, height: 40), size: 30, color: color(0xF3C1D5), weight: .bold, alignment: .center)
    drawText("VENKATESWARA", in: CGRect(x: 145 + slide, y: 63, width: 300, height: 28), size: 18, color: color(0xFFF7FB), weight: .bold)
    drawText("MEDICAL STORE", in: CGRect(x: 145 + slide, y: 91, width: 250, height: 22), size: 12, color: color(0xD7B8C8), weight: .bold)
    drawTag("PLAIN-LANGUAGE GUIDE", x: 675, y: 69, width: 220, accent: color(0xF0B5CD))
    drawGuideAvatar(x: 914, y: 50, size: 92, progress: progress)

    drawText(themedScene.kicker, in: CGRect(x: 76 + slide, y: 232, width: 880, height: 30), size: 16, color: color(0xF0B5CD), weight: .bold)
    drawText(themedScene.title, in: CGRect(x: 72 + slide, y: 276, width: 930, height: 206), size: 64, color: color(0xFFF7FB), weight: .bold, lineSpacing: 0)
    let applicationScene = DemoScene(
        kicker: themedScene.kicker,
        title: themedScene.title,
        narration: themedScene.narration,
        visual: themedScene.visual,
        accent: color(0xA65378)
    )
    drawMockWindow(applicationScene, progress: progress)

    roundedRect(CGRect(x: 72, y: 1390, width: 936, height: 350), radius: 26, fill: color(0x321D2D), stroke: themedScene.accent.withAlphaComponent(0.5), lineWidth: 1.5)
    drawText("LISTEN · READ · FOLLOW EACH STEP", in: CGRect(x: 104, y: 1422, width: 600, height: 22), size: 13, color: color(0xF0B5CD), weight: .bold)
    drawText(themedScene.narration, in: CGRect(x: 104, y: 1464, width: 868, height: 245), size: 27, color: color(0xFFF7FB), lineSpacing: 8)

    drawText("CUSTOMER AND STORE PAGES · EXPLAINED STEP BY STEP", in: CGRect(x: 76, y: 1780, width: 850, height: 25), size: 12, color: color(0xE1C5D2), weight: .bold)
    roundedRect(CGRect(x: 76, y: 1840, width: 928, height: 8), radius: 4, fill: color(0x28372F))
    roundedRect(CGRect(x: 76, y: 1840, width: max(8, 928 * CGFloat(globalProgress)), height: 8), radius: 4, fill: color(0xD77EA4))
    drawText(String(format: "%02d", index + 1), in: CGRect(x: 936, y: 1780, width: 68, height: 24), size: 14, color: color(0xF0B5CD), weight: .bold, alignment: .right)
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

func writeWebVTT(timings: [SceneTiming], output: URL) throws {
    var cursor = 0.0
    var entries = ["WEBVTT", ""]
    for (index, timing) in timings.enumerated() {
        let end = cursor + timing.voiceDuration
        let startTimestamp = formatTimestamp(cursor).replacingOccurrences(of: ",", with: ".")
        let endTimestamp = formatTimestamp(end).replacingOccurrences(of: ",", with: ".")
        entries.append("\(index + 1)\n\(startTimestamp) --> \(endTimestamp)\n\(scenes[index].narration)")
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
    try writeWebVTT(timings: timings, output: webVTTURL)
    print("Created \(outputURL.path)")
    print("Created \(subtitlesURL.path)")
    print("Created \(webVTTURL.path)")
    print(String(format: "Duration: %.1f seconds · %d×%d · H.264 + local English voiceover", cursor, width, height))
} catch {
    let details = error as NSError
    fputs("Demo video generation failed: \(details.domain) \(details.code) \(details.userInfo)\n", stderr)
    exit(EXIT_FAILURE)
}
