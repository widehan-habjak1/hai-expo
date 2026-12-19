import AppKit
import QuartzCore

// HAI Expo Cursors (한국어): a click-through overlay that draws one labelled cursor per HAI agent that is really working.
// It never moves the user's mouse and never clicks; every movement follows a new backend event.

/// `app` / `target`: the real desktop window the agent is working in (Chrome, Code, Finder); target is [x, y, w, h] in points.
struct AgentState: Decodable {
    let id: String; let name: String; let state: String; let detail: String; let moves: Int
    let app: String?; let target: [Double]?
    /// pointer: "text" while the agent types (I-beam). at: exact screen point [x, y] of what it is about to click/type in.
    /// clicks: counter; each step is one click ripple where the cursor is.
    let pointer: String?; let at: [Double]?; let clicks: Int?
}
struct PanelItem: Decodable { let primary: String; let secondary: String }
/// One agent's real work product: research sources, a study timetable, GitHub files under review, plan items.
struct Panel: Decodable { let agent: String; let title: String; let items: [PanelItem]; let seq: Int }
struct Snapshot: Decodable { let seq: Int; let agents: [AgentState]; let panels: [Panel] }

let VERB: [String: String] = ["research": "확인 중", "school": "작성 중", "developer": "리뷰 중", "business": "정리 중", "personal": "배치 중"]

let LIVE: Set<String> = ["running", "thinking", "working", "searching", "planning", "analyzing", "delegated", "context", "resuming"]

func color(_ id: String) -> NSColor {
    let hex: [String: UInt32] = ["core": 0x65E6F2, "research": 0x5A8CFF, "school": 0x5CE0AE, "developer": 0xA88BFF,
                                 "business": 0xF6C66B, "personal": 0x40E0CC]
    let value = hex[id] ?? [0xFF8A65, 0xF06292, 0x81C784, 0x4FC3F7][Int(id.unicodeScalars.reduce(0) { ($0 + $1.value) % 4 })]
    return NSColor(srgbRed: CGFloat((value >> 16) & 255) / 255, green: CGFloat((value >> 8) & 255) / 255,
                   blue: CGFloat(value & 255) / 255, alpha: 1)
}

/// Region (as fractions of the screen) where each agent works, mirroring the Overview stage layout.
func region(_ id: String) -> CGRect {
    switch id {
    case "research": return CGRect(x: 0.58, y: 0.16, width: 0.3, height: 0.3)
    case "school": return CGRect(x: 0.1, y: 0.14, width: 0.28, height: 0.3)
    case "developer": return CGRect(x: 0.6, y: 0.5, width: 0.3, height: 0.3)
    case "business": return CGRect(x: 0.36, y: 0.6, width: 0.28, height: 0.28)
    case "personal": return CGRect(x: 0.1, y: 0.5, width: 0.28, height: 0.3)
    default: return CGRect(x: 0.35, y: 0.3, width: 0.3, height: 0.3)
    }
}

func arrowPath() -> CGPath {
    let p = CGMutablePath()
    p.move(to: CGPoint(x: 0, y: 0))
    p.addLine(to: CGPoint(x: 0, y: 22))
    p.addLine(to: CGPoint(x: 5.6, y: 16.8))
    p.addLine(to: CGPoint(x: 9.4, y: 25.2))
    p.addLine(to: CGPoint(x: 13, y: 23.6))
    p.addLine(to: CGPoint(x: 9.3, y: 15.4))
    p.addLine(to: CGPoint(x: 16.6, y: 15.4))
    p.closeSubpath()
    return p
}

/// Text cursor (I-beam), centred on (0, 0) so it sits right where the agent types.
func beamPath() -> CGPath {
    let p = CGMutablePath()
    let pts: [(CGFloat, CGFloat)] = [(-5, -11), (5, -11), (5, -8.6), (1.3, -8.6), (1.3, 8.6), (5, 8.6), (5, 11), (-5, 11),
                                     (-5, 8.6), (-1.3, 8.6), (-1.3, -8.6), (-5, -8.6)]
    p.move(to: CGPoint(x: pts[0].0, y: pts[0].1))
    for (x, y) in pts.dropFirst() { p.addLine(to: CGPoint(x: x, y: y)) }
    p.closeSubpath()
    return p
}

final class CursorLayer: CALayer {
    let arrow = CAShapeLayer()
    let beam = CAShapeLayer()
    var typing = false
    var typeOrigin = CGPoint.zero
    var typed: CGFloat = 0
    var line: CGFloat = 0
    var at: CGPoint?
    var clicks = -1
    let pill = CALayer()
    let text = CATextLayer()
    var moves = -1
    var state = ""
    var scale: CGFloat = 2

    init(id: String, scale: CGFloat) {
        super.init()
        self.scale = scale
        let tint = color(id)
        arrow.path = arrowPath()
        arrow.fillColor = tint.cgColor
        arrow.strokeColor = NSColor.white.cgColor
        arrow.lineWidth = 1.6
        arrow.lineJoin = .round
        arrow.shadowColor = NSColor.black.cgColor
        arrow.shadowOpacity = 0.45
        arrow.shadowRadius = 4
        arrow.shadowOffset = CGSize(width: 0, height: 2)
        pill.backgroundColor = tint.cgColor
        pill.cornerRadius = 11
        pill.shadowColor = tint.cgColor
        pill.shadowOpacity = 0.55
        pill.shadowRadius = 10
        pill.shadowOffset = .zero
        text.fontSize = 12.5
        text.font = (NSFont(name: "Apple SD Gothic Neo SemiBold", size: 12.5) ?? NSFont.systemFont(ofSize: 12.5, weight: .semibold))
        text.foregroundColor = NSColor(srgbRed: 0.03, green: 0.05, blue: 0.09, alpha: 1).cgColor
        text.contentsScale = scale
        text.truncationMode = .end
        beam.path = beamPath()
        beam.fillColor = tint.cgColor
        beam.strokeColor = NSColor.white.cgColor
        beam.lineWidth = 1.4
        beam.lineJoin = .round
        beam.shadowColor = NSColor.black.cgColor
        beam.shadowOpacity = 0.45
        beam.shadowRadius = 4
        beam.shadowOffset = CGSize(width: 0, height: 2)
        beam.isHidden = true
        pill.addSublayer(text)
        addSublayer(pill)
        addSublayer(arrow)
        addSublayer(beam)
        bounds = CGRect(x: 0, y: 0, width: 1, height: 1)
    }
    override init(layer: Any) { super.init(layer: layer) }
    required init?(coder: NSCoder) { fatalError() }

    func label(_ value: String) {
        let font = (NSFont(name: "Apple SD Gothic Neo SemiBold", size: 12.5) ?? NSFont.systemFont(ofSize: 12.5, weight: .semibold))
        let width = min(320, ceil((value as NSString).size(withAttributes: [.font: font]).width) + 24)
        CATransaction.begin()
        CATransaction.setAnimationDuration(0.25)
        pill.frame = CGRect(x: 14, y: 24, width: width, height: 24)
        text.frame = CGRect(x: 12, y: 4, width: width - 24, height: 17)
        text.string = value
        CATransaction.commit()
    }

    /// Arrow ⇄ I-beam. Typing starts a caret walk from where the cursor is.
    func setTyping(_ on: Bool) {
        guard on != typing else { return }
        typing = on
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        arrow.isHidden = on
        beam.isHidden = !on
        CATransaction.commit()
        if on {
            typeOrigin = position
            typed = 0
            line = 0
            hover(false)
            let blink = CABasicAnimation(keyPath: "opacity")
            blink.fromValue = 1
            blink.toValue = 0.35
            blink.duration = 0.5
            blink.autoreverses = true
            blink.repeatCount = .infinity
            beam.add(blink, forKey: "blink")
        } else {
            beam.removeAnimation(forKey: "blink")
        }
    }

    /// While typing, the I-beam walks right like a caret and wraps to the next line.
    func typeStep() {
        typed += CGFloat.random(in: 3...7)
        if typed > 150 { typed = 0; line = (line + 1).truncatingRemainder(dividingBy: 6) }
        CATransaction.begin()
        CATransaction.setAnimationDuration(0.3)
        position = CGPoint(x: typeOrigin.x + typed, y: typeOrigin.y + line * 18)
        CATransaction.commit()
    }

    func glide(to point: CGPoint, duration: CFTimeInterval = 1.15) {
        let from = presentation()?.position ?? position
        let path = CGMutablePath()
        path.move(to: from)
        let mid = CGPoint(x: (from.x + point.x) / 2 + CGFloat.random(in: -60...60),
                          y: (from.y + point.y) / 2 + CGFloat.random(in: -50...50))
        path.addQuadCurve(to: point, control: mid)
        let move = CAKeyframeAnimation(keyPath: "position")
        move.path = path
        move.duration = duration
        move.timingFunction = CAMediaTimingFunction(controlPoints: 0.45, 0, 0.2, 1)
        position = point
        add(move, forKey: "glide")
    }

    func hover(_ on: Bool) {
        if !on { arrow.removeAnimation(forKey: "hover"); pill.removeAnimation(forKey: "hover"); return }
        if arrow.animation(forKey: "hover") != nil { return }
        let bob = CABasicAnimation(keyPath: "transform.translation.y")
        bob.fromValue = -3
        bob.toValue = 3
        bob.duration = 1.2
        bob.autoreverses = true
        bob.repeatCount = .infinity
        bob.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
        arrow.add(bob, forKey: "hover")
        pill.add(bob, forKey: "hover")
    }

    func pulse(in parent: CALayer, at point: CGPoint, tint: NSColor) {
        let ring = CAShapeLayer()
        ring.path = CGPath(ellipseIn: CGRect(x: -14, y: -14, width: 28, height: 28), transform: nil)
        ring.fillColor = NSColor.clear.cgColor
        ring.strokeColor = tint.cgColor
        ring.lineWidth = 2
        ring.position = point
        parent.addSublayer(ring)
        let grow = CABasicAnimation(keyPath: "transform.scale")
        grow.fromValue = 0.3
        grow.toValue = 1.6
        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = 0.9
        fade.toValue = 0
        let group = CAAnimationGroup()
        group.animations = [grow, fade]
        group.duration = 0.6
        group.isRemovedOnCompletion = false
        group.fillMode = .forwards
        CATransaction.begin()
        CATransaction.setCompletionBlock { ring.removeFromSuperlayer() }
        ring.add(group, forKey: "pulse")
        CATransaction.commit()
    }
}

final class Overlay: NSObject, NSApplicationDelegate {
    var window: NSWindow!
    var root = CALayer()
    var cursors: [String: CursorLayer] = [:]
    var panels: [String: CALayer] = [:]
    var panelSeq: [String: Int] = [:]
    var tours: [String: [DispatchWorkItem]] = [:]
    var endpoint = URL(string: "http://127.0.0.1:8100/api/desk/cursors")!
    var idleSince = Date()
    var failures = 0
    var size: CGSize = .zero
    var scale: CGFloat = 2

    func applicationDidFinishLaunching(_ notification: Notification) {
        let args = CommandLine.arguments
        if let i = args.firstIndex(of: "--endpoint"), i + 1 < args.count, let url = URL(string: args[i + 1]),
           url.host == "127.0.0.1" || url.host == "localhost" {
            endpoint = url
        }
        guard let screen = NSScreen.screens.first else { NSApp.terminate(nil); return }
        size = screen.frame.size
        scale = screen.backingScaleFactor
        window = NSWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = false
        window.ignoresMouseEvents = true
        window.level = .statusBar
        window.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
        let view = NSView(frame: CGRect(origin: .zero, size: size))
        view.wantsLayer = true
        root.frame = view.bounds
        root.isGeometryFlipped = true
        view.layer?.addSublayer(root)
        window.contentView = view
        window.orderFrontRegardless()
        Timer.scheduledTimer(withTimeInterval: 0.35, repeats: true) { [weak self] _ in self?.poll() }
        poll()
    }

    func poll() {
        URLSession.shared.dataTask(with: endpoint) { [weak self] data, _, error in
            DispatchQueue.main.async {
                guard let self = self else { return }
                guard error == nil, let data = data, let snap = try? JSONDecoder().decode(Snapshot.self, from: data) else {
                    self.failures += 1
                    if self.failures > 40 { NSApp.terminate(nil) }  // backend gone ~14 s
                    return
                }
                self.failures = 0
                self.apply(snap)
            }
        }.resume()
    }

    var wandered: [String: Date] = [:]

    /// Frame (top-left origin, points) of the frontmost on-screen window owned by `owner`.
    func windowRect(owner: String) -> CGRect? {
        guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]
        else { return nil }
        for info in list where (info[kCGWindowOwnerName as String] as? String) == owner && (info[kCGWindowLayer as String] as? Int) == 0 {
            if let bounds = info[kCGWindowBounds as String] as? NSDictionary,
               let rect = CGRect(dictionaryRepresentation: bounds as CFDictionary), rect.width > 200, rect.height > 150 {
                return rect
            }
        }
        return nil
    }

    /// Where the agent's cursor works: inside its real window if it has one, else its corner of the stage.
    func area(_ agent: AgentState) -> CGRect {
        var rect: CGRect?
        if let t = agent.target, t.count == 4 { rect = CGRect(x: t[0], y: t[1], width: t[2], height: t[3]) }
        else if let app = agent.app { rect = windowRect(owner: app) }
        if let r = rect { return CGRect(x: r.minX + 40, y: r.minY + 90, width: max(40, r.width - 80), height: max(40, r.height - 130)) }
        let f = region(agent.id)
        return CGRect(x: f.minX * size.width, y: f.minY * size.height, width: f.width * size.width, height: f.height * size.height)
    }

    func spot(in rect: CGRect) -> CGPoint {
        CGPoint(x: rect.minX + CGFloat.random(in: 0...rect.width), y: rect.minY + CGFloat.random(in: 0...rect.height))
    }

    func point(in rect: CGRect) -> CGPoint {
        CGPoint(x: (rect.minX + CGFloat.random(in: 0...rect.width)) * size.width,
                y: (rect.minY + CGFloat.random(in: 0...rect.height)) * size.height)
    }

    func apply(_ snap: Snapshot) {
        let ids = Set(snap.agents.map { $0.id })
        for (id, layer) in cursors where !ids.contains(id) {
            cursors[id] = nil
            CATransaction.begin()
            CATransaction.setAnimationDuration(0.5)
            CATransaction.setCompletionBlock { layer.removeFromSuperlayer() }
            layer.opacity = 0
            CATransaction.commit()
        }
        for agent in snap.agents {
            let live = LIVE.contains(agent.state)
            let layer = cursors[agent.id] ?? {
                let created = CursorLayer(id: agent.id, scale: scale)
                created.position = CGPoint(x: size.width / 2, y: size.height * 0.42)  // emerges from HAI Core
                created.opacity = 0
                root.addSublayer(created)
                cursors[agent.id] = created
                CATransaction.begin()
                CATransaction.setAnimationDuration(0.4)
                created.opacity = 1
                CATransaction.commit()
                return created
            }()
            let status = live ? agent.detail : (agent.state == "completed" ? "완료 ✓" : "중단됨")
            layer.label("\(agent.name) · \(status)")
            let typing = live && agent.pointer == "text"
            let wasTyping = layer.typing
            layer.setTyping(typing)
            layer.hover(live && !typing)
            let touring = !(tours[agent.id] ?? []).isEmpty
            let exact = agent.at.flatMap { $0.count == 2 ? CGPoint(x: $0[0], y: $0[1]) : nil }
            if let clicks = agent.clicks {  // a real click by the agent: ripple where its cursor landed
                if layer.clicks >= 0 && clicks != layer.clicks { layer.pulse(in: root, at: layer.position, tint: color(agent.id)) }
                layer.clicks = clicks
            }
            if let point = exact, !typing {
                layer.moves = agent.moves
                if layer.at != point {
                    layer.at = point
                    layer.glide(to: point, duration: 0.8)
                    wandered[agent.id] = Date()
                }
            } else if typing {
                layer.moves = agent.moves
                if wasTyping { layer.typeStep() }
                else if exact == nil {  // typing in an editor window: start at a spot in its upper half
                    let rect = area(agent)
                    let start = CGPoint(x: rect.minX + rect.width * 0.1, y: rect.minY + rect.height * CGFloat.random(in: 0.1...0.4))
                    layer.glide(to: start, duration: 0.8)
                    layer.typeOrigin = start
                }
            } else if layer.moves != agent.moves && !touring {
                layer.moves = agent.moves
                layer.glide(to: spot(in: area(agent)))
                wandered[agent.id] = Date()
            } else if live && !touring && agent.app != nil && exact == nil && Date().timeIntervalSince(wandered[agent.id] ?? .distantPast) > 2.4 {
                // keeps working inside its window: move, then a click ripple where it lands
                let target = spot(in: area(agent))
                layer.glide(to: target, duration: 0.9)
                wandered[agent.id] = Date()
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.9) { [weak self] in
                    guard let self = self else { return }
                    layer.pulse(in: self.root, at: target, tint: color(agent.id))
                }
            }
            layer.state = agent.state
        }
        let live = Set(snap.panels.map { $0.agent })
        for (agent, box) in panels where !live.contains(agent) { hidePanel(agent, box) }
        for item in snap.panels where panelSeq[item.agent] != item.seq {
            panelSeq[item.agent] = item.seq
            showPanel(item)
        }
        if snap.agents.isEmpty && snap.panels.isEmpty {
            if Date().timeIntervalSince(idleSince) > 30 { NSApp.terminate(nil) }
        } else {
            idleSince = Date()
        }
    }

    func hidePanel(_ agent: String, _ box: CALayer) {
        tours[agent]?.forEach { $0.cancel() }
        tours[agent] = nil
        panels[agent] = nil
        panelSeq[agent] = nil
        CATransaction.begin()
        CATransaction.setAnimationDuration(0.35)
        CATransaction.setCompletionBlock { box.removeFromSuperlayer() }
        box.opacity = 0
        CATransaction.commit()
    }

    /// Where each agent's work panel sits (mirrors its corner of the Overview stage).
    func origin(_ agent: String, width: CGFloat, height: CGFloat) -> CGPoint {
        let margin: CGFloat = 48
        var point: CGPoint
        switch agent {
        case "research": point = CGPoint(x: size.width - width - margin, y: 96)
        case "school": point = CGPoint(x: margin, y: 96)
        case "developer": point = CGPoint(x: size.width - width - margin, y: size.height * 0.5)
        case "personal": point = CGPoint(x: margin, y: size.height * 0.5)
        default: point = CGPoint(x: (size.width - width) / 2, y: size.height - height - 110)
        }
        point.y = max(40, min(point.y, size.height - height - 40))
        return point
    }

    /// The agent's cursor visits every item it really produced or read, one by one.
    func showPanel(_ panel: Panel) {
        if let old = panels[panel.agent] { hidePanel(panel.agent, old) }
        guard !panel.items.isEmpty else { return }
        let tint = color(panel.agent)
        let width: CGFloat = 380
        let rowHeight: CGFloat = 46
        let height = 52 + rowHeight * CGFloat(panel.items.count)
        let box = CALayer()
        box.frame = CGRect(origin: origin(panel.agent, width: width, height: height), size: CGSize(width: width, height: height))
        box.backgroundColor = NSColor(srgbRed: 0.05, green: 0.085, blue: 0.14, alpha: 0.94).cgColor
        box.cornerRadius = 16
        box.borderWidth = 1
        box.borderColor = tint.withAlphaComponent(0.45).cgColor
        box.shadowColor = NSColor.black.cgColor
        box.shadowOpacity = 0.5
        box.shadowRadius = 24
        box.opacity = 0
        let title = CATextLayer()
        title.string = panel.title
        title.font = NSFont(name: "Apple SD Gothic Neo Medium", size: 11) ?? NSFont.monospacedSystemFont(ofSize: 11, weight: .medium)
        title.fontSize = 11
        title.foregroundColor = tint.cgColor
        title.contentsScale = scale
        title.truncationMode = .end
        title.frame = CGRect(x: 18, y: 18, width: width - 36, height: 16)
        box.addSublayer(title)
        root.insertSublayer(box, at: 0)
        panels[panel.agent] = box
        CATransaction.begin()
        CATransaction.setAnimationDuration(0.35)
        box.opacity = 1
        CATransaction.commit()
        let verb = VERB[panel.agent] ?? "처리 중"
        let name = cursors[panel.agent].map { _ in panel.title.components(separatedBy: " · ").first ?? "" } ?? ""
        var items: [DispatchWorkItem] = []
        for (index, entry) in panel.items.enumerated() {
            let item = DispatchWorkItem { [weak self, weak box] in
                guard let self = self, let box = box else { return }
                let row = CALayer()
                row.frame = CGRect(x: 10, y: 44 + rowHeight * CGFloat(index), width: width - 20, height: rowHeight - 6)
                row.cornerRadius = 10
                row.backgroundColor = tint.withAlphaComponent(0.12).cgColor
                row.opacity = 0
                let number = CATextLayer()
                number.string = String(format: "%02d", index + 1)
                number.font = NSFont.monospacedSystemFont(ofSize: 10, weight: .medium)
                number.fontSize = 10
                number.foregroundColor = tint.cgColor
                number.contentsScale = self.scale
                number.frame = CGRect(x: 12, y: 13, width: 22, height: 14)
                row.addSublayer(number)
                let lines: [(CGFloat, String, NSFont, CGFloat)] = [
                    (6, entry.primary, NSFont(name: "Apple SD Gothic Neo SemiBold", size: 13) ?? NSFont.systemFont(ofSize: 13, weight: .semibold), 1),
                    (23, entry.secondary, NSFont(name: "Apple SD Gothic Neo Regular", size: 10.5) ?? NSFont.systemFont(ofSize: 10.5), 0.6)]
                for (offset, value, font, alpha) in lines where !value.isEmpty {
                    let text = CATextLayer()
                    text.string = value
                    text.font = font
                    text.fontSize = font.pointSize
                    text.foregroundColor = NSColor.white.withAlphaComponent(alpha).cgColor
                    text.contentsScale = self.scale
                    text.truncationMode = .end
                    text.frame = CGRect(x: 38, y: entry.secondary.isEmpty ? 12 : offset, width: width - 70, height: 16)
                    row.addSublayer(text)
                }
                box.addSublayer(row)
                CATransaction.begin()
                CATransaction.setAnimationDuration(0.3)
                row.opacity = 1
                CATransaction.commit()
                let target = CGPoint(x: box.frame.minX + width - 64, y: box.frame.minY + row.frame.midY)
                if let cursor = self.cursors[panel.agent] {
                    cursor.glide(to: target, duration: 0.55)
                    cursor.label("\(name.isEmpty ? panel.title : name) · \(entry.primary) \(verb)")
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.55) {
                        cursor.pulse(in: self.root, at: target, tint: tint)
                        row.backgroundColor = tint.withAlphaComponent(0.22).cgColor
                    }
                }
                if index == panel.items.count - 1 { self.tours[panel.agent] = nil }
            }
            items.append(item)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4 + 0.8 * Double(index), execute: item)
        }
        tours[panel.agent] = items
    }
}

let app = NSApplication.shared
let delegate = Overlay()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
