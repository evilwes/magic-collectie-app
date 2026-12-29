import AppKit
import WebKit

// Magic Collectie — zelfstandige Mac-app.
// De app start een kleine lokale server (meegeleverde server.py) op
// 127.0.0.1 en toont de collectie in een eigen venster. De collectie
// staat in ~/Library/Application Support/MagicCollectie/collection.json
// en gaat nergens anders heen. Alleen kaart-art en prijzen komen van
// Scryfall, als de Mac internet heeft.

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var webView: WKWebView!
    var server: Process?
    let poort = 8890

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.userContentController.add(self, name: "magicNative")
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1100, height: 800),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        window.title = "Magic Collectie"
        window.contentView = webView
        window.center()
        window.setFrameAutosaveName("MagicCollectieMainWindow")
        window.makeKeyAndOrderFront(nil)
        buildMenu()
        startServerEnLaad()
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        server?.terminate()
    }

    func dataMap() -> URL {
        let basis = FileManager.default.urls(for: .applicationSupportDirectory,
                                             in: .userDomainMask).first!
        let map = basis.appendingPathComponent("MagicCollectie", isDirectory: true)
        try? FileManager.default.createDirectory(at: map, withIntermediateDirectories: true)
        return map
    }

    func startServerEnLaad() {
        guard let webMap = Bundle.main.resourceURL?.appendingPathComponent("web"),
              FileManager.default.fileExists(atPath: webMap.appendingPathComponent("server.py").path)
        else {
            toonFout("De app-bestanden ontbreken in deze build.")
            return
        }
        let proces = Process()
        proces.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        proces.arguments = [webMap.appendingPathComponent("server.py").path, String(poort)]
        var omgeving = ProcessInfo.processInfo.environment
        omgeving["MAGIC_DATA"] = dataMap().appendingPathComponent("collection.json").path
        omgeving["MAGIC_HOST"] = "127.0.0.1"
        proces.environment = omgeving
        proces.standardOutput = FileHandle.nullDevice
        proces.standardError = FileHandle.nullDevice
        do {
            try proces.run()
            server = proces
        } catch {
            toonFout("Python 3 kon niet starten. Installeer de Xcode Command Line Tools en probeer opnieuw.")
            return
        }
        // Even wachten tot de server antwoordt, dan laden.
        DispatchQueue.global().async {
            for _ in 0..<50 {
                if let url = URL(string: "http://127.0.0.1:\(self.poort)/"),
                   (try? Data(contentsOf: url)) != nil {
                    DispatchQueue.main.async { self.webView.load(URLRequest(url: url)) }
                    return
                }
                Thread.sleep(forTimeInterval: 0.2)
            }
            DispatchQueue.main.async {
                self.toonFout("De lokale server startte niet. Sluit de app en probeer opnieuw.")
            }
        }
    }


    // MARK: - Native brug: iCloud Drive-back-up en macOS-deelmenu
    // Geen iCloud-container-entitlement nodig (dat vraagt een Apple-
    // ontwikkelaarsaccount): de back-up gaat als gewoon bestand naar de
    // iCloud Drive-map van de gebruiker en synchroniseert zo tussen Macs.
    func icloudMap() -> URL? {
        let thuis = FileManager.default.homeDirectoryForCurrentUser
        let drive = thuis.appendingPathComponent(
            "Library/Mobile Documents/com~apple~CloudDocs", isDirectory: true)
        guard FileManager.default.fileExists(atPath: drive.path) else { return nil }
        let map = drive.appendingPathComponent("Magic Collectie", isDirectory: true)
        try? FileManager.default.createDirectory(at: map, withIntermediateDirectories: true)
        return map
    }

    func meldingNaarWeb(_ tekst: String) {
        let veilig = tekst.replacingOccurrences(of: "\\", with: "\\\\")
                          .replacingOccurrences(of: "'", with: "\\'")
        webView.evaluateJavaScript("window.magicNativeMelding('\(veilig)')") { _, _ in }
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard message.name == "magicNative",
              let body = message.body as? [String: Any],
              let actie = body["actie"] as? String else { return }
        switch actie {
        case "icloud-backup":
            guard let map = icloudMap() else {
                toonFout("iCloud Drive is niet ingeschakeld op deze Mac. Zet iCloud Drive aan in Systeeminstellingen en probeer opnieuw.")
                return
            }
            do {
                if let inhoud = body["inhoud"] as? String {
                    try inhoud.write(to: map.appendingPathComponent("magic-collectie-backup.json"),
                                     atomically: true, encoding: .utf8)
                }
                if let csv = body["csv"] as? String {
                    try csv.write(to: map.appendingPathComponent("magic-collectie-backup.csv"),
                                  atomically: true, encoding: .utf8)
                }
                meldingNaarWeb("Back-up bewaard in iCloud Drive")
            } catch {
                toonFout("Back-up naar iCloud Drive mislukt: \(error.localizedDescription)")
            }
        case "icloud-herstel":
            guard let map = icloudMap() else {
                toonFout("iCloud Drive is niet ingeschakeld op deze Mac.")
                return
            }
            let bestand = map.appendingPathComponent("magic-collectie-backup.json")
            guard let inhoud = try? String(contentsOf: bestand, encoding: .utf8) else {
                toonFout("Geen back-up gevonden in iCloud Drive → Magic Collectie. Maak eerst een back-up op een van je Macs en wacht tot iCloud klaar is met synchroniseren.")
                return
            }
            let alert = NSAlert()
            alert.messageText = "Terugzetten uit iCloud?"
            alert.informativeText = "De collectie op deze Mac wordt vervangen door de back-up uit iCloud Drive. Dit is geen live synchronisatie."
            alert.addButton(withTitle: "Terugzetten")
            alert.addButton(withTitle: "Annuleer")
            alert.beginSheetModal(for: window) { [weak self] response in
                guard response == .alertFirstButtonReturn, let self else { return }
                let json = (try? JSONSerialization.data(withJSONObject: [inhoud]))
                    .flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
                self.webView.evaluateJavaScript(
                    "window.magicIcloudHerstel(\(json)[0])") { _, _ in }
            }
        case "deel-bestand":
            guard let naam = body["naam"] as? String,
                  let base64 = body["base64"] as? String,
                  let data = Data(base64Encoded: base64) else { return }
            let tijdelijk = FileManager.default.temporaryDirectory
                .appendingPathComponent(naam)
            do {
                try data.write(to: tijdelijk)
                let picker = NSSharingServicePicker(items: [tijdelijk])
                if let view = window.contentView {
                    picker.show(relativeTo: view.bounds, of: view, preferredEdge: .maxY)
                }
            } catch {
                toonFout("Delen mislukt: \(error.localizedDescription)")
            }
        default:
            break
        }
    }

    func toonFout(_ tekst: String) {
        let alert = NSAlert()
        alert.messageText = "Magic Collectie"
        alert.informativeText = tekst
        alert.addButton(withTitle: "OK")
        alert.beginSheetModal(for: window) { _ in }
    }

    @available(macOS 11.3, *)
    func webView(_ webView: WKWebView,
                 navigationAction: WKNavigationAction,
                 didBecome download: WKDownload) {
        download.delegate = self
    }

    @available(macOS 11.3, *)
    func webView(_ webView: WKWebView,
                 navigationResponse: WKNavigationResponse,
                 didBecome download: WKDownload) {
        download.delegate = self
    }

    // Externe links (Scryfall) in de standaardbrowser openen.
    func webView(_ webView: WKWebView,
                 decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if #available(macOS 11.3, *), navigationAction.shouldPerformDownload {
            decisionHandler(.download)
            return
        }
        guard let url = navigationAction.request.url, let host = url.host else {
            decisionHandler(.allow)
            return
        }
        if navigationAction.navigationType == .linkActivated && host != "127.0.0.1" {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
        } else {
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView,
                 createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if navigationAction.targetFrame == nil, let url = navigationAction.request.url {
            if url.host == "127.0.0.1" {
                webView.load(URLRequest(url: url))
            } else {
                NSWorkspace.shared.open(url)
            }
        }
        return nil
    }

    // CSV-import: gewoon macOS-bestandsvenster.
    func webView(_ webView: WKWebView,
                 runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView,
                 runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView,
                 runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Annuleer")
        alert.beginSheetModal(for: window) { response in
            completionHandler(response == .alertFirstButtonReturn)
        }
    }

    @objc func herlaad() { webView.reload() }
    @objc func zoomIn() { webView.pageZoom = min(webView.pageZoom + 0.1, 3.0) }
    @objc func zoomOut() { webView.pageZoom = max(webView.pageZoom - 0.1, 0.5) }
    @objc func zoomReset() { webView.pageZoom = 1.0 }
    @objc func sluitVenster() { window.performClose(nil) }
    @objc func openDataMap() { NSWorkspace.shared.open(dataMap()) }

    func buildMenu() {
        let mainMenu = NSMenu()
        let appItem = NSMenuItem()
        mainMenu.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Over Magic Collectie",
                        action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
                        keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Stop Magic Collectie",
                        action: #selector(NSApplication.terminate(_:)),
                        keyEquivalent: "q")
        appItem.submenu = appMenu

        let fileItem = NSMenuItem()
        mainMenu.addItem(fileItem)
        let fileMenu = NSMenu(title: "Archief")
        fileMenu.addItem(withTitle: "Open data-map (back-ups)",
                         action: #selector(openDataMap), keyEquivalent: "")
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: "Sluit venster",
                         action: #selector(sluitVenster), keyEquivalent: "w")
        fileItem.submenu = fileMenu

        let editItem = NSMenuItem()
        mainMenu.addItem(editItem)
        let editMenu = NSMenu(title: "Bewerken")
        editMenu.addItem(withTitle: "Knippen", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Kopiëren", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Plakken", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Selecteer alles",
                         action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu

        let viewItem = NSMenuItem()
        mainMenu.addItem(viewItem)
        let viewMenu = NSMenu(title: "Weergave")
        viewMenu.addItem(withTitle: "Herlaad", action: #selector(herlaad), keyEquivalent: "r")
        viewMenu.addItem(.separator())
        viewMenu.addItem(withTitle: "Groter", action: #selector(zoomIn), keyEquivalent: "+")
        viewMenu.addItem(withTitle: "Kleiner", action: #selector(zoomOut), keyEquivalent: "-")
        viewMenu.addItem(withTitle: "Normale grootte", action: #selector(zoomReset), keyEquivalent: "0")
        viewItem.submenu = viewMenu

        NSApp.mainMenu = mainMenu
    }
}

// CSV-export downloadt naar de Downloads-map.
@available(macOS 11.3, *)
extension AppDelegate: WKDownloadDelegate {
    func download(_ download: WKDownload,
                  decideDestinationUsing response: URLResponse,
                  suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let downloads = FileManager.default.urls(for: .downloadsDirectory,
                                                 in: .userDomainMask).first
            ?? FileManager.default.homeDirectoryForCurrentUser
        var destination = downloads.appendingPathComponent(suggestedFilename)
        let base = destination.deletingPathExtension().lastPathComponent
        let ext = destination.pathExtension
        var counter = 1
        while FileManager.default.fileExists(atPath: destination.path) {
            let name = ext.isEmpty ? "\(base) (\(counter))" : "\(base) (\(counter)).\(ext)"
            destination = downloads.appendingPathComponent(name)
            counter += 1
        }
        completionHandler(destination)
    }

    func downloadDidFinish(_ download: WKDownload) {}
    func download(_ download: WKDownload,
                  didFailWithError error: Error,
                  resumeData: Data?) {}
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
