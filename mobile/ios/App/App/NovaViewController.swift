import UIKit
import Capacitor

/* Registers Nova's own native plugins (Main.storyboard points here). */
class NovaViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(NovaHttpPlugin())
    }
}
