import AppKit
import QuartzCore

// HAI Expo Cursors (한국어): a click-through overlay that draws one labelled cursor per HAI agent that is really working.
// It never moves the user's mouse and never clicks; every movement follows a new backend event.

struct AgentState: Decodable { let id: String; let name: String; let state: String; let detail: String; let moves: Int }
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

final class CursorLayer: CALayer {
    let arrow = CAShapeLayer()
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
        pill.addSublayer(text)
        addSublayer(pill)
        addSublayer(arrow)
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
            layer.hover(live)
            let touring = !(tours[agent.id] ?? []).isEmpty
            if layer.moves != agent.moves && !touring {
                layer.moves = agent.moves
                layer.glide(to: point(in: region(agent.id)))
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
