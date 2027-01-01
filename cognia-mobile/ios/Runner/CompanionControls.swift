import Flutter
import UIKit

/// UIKit owns the interactive material, symbols, accessibility and hit testing.
/// The task model and all command/permission checks remain in Flutter.
final class CompanionControls: NSObject, FlutterPlatformViewFactory {
  private let registrar: FlutterPluginRegistrar

  init(registrar: FlutterPluginRegistrar) {
    self.registrar = registrar
    super.init()
    let alerts = FlutterMethodChannel(name: "cognia/alerts", binaryMessenger: registrar.messenger())
    alerts.setMethodCallHandler { [weak self] call, result in
      guard call.method == "confirm" else { return result(FlutterMethodNotImplemented) }
      guard let args = call.arguments as? [String: Any],
            let presenter = self?.registrar.viewController,
            presenter.viewIfLoaded?.window != nil, presenter.presentedViewController == nil
      else { return result(false) }
      let alert = UIAlertController(title: args["title"] as? String,
                                    message: args["detail"] as? String, preferredStyle: .alert)
      alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in result(false) })
      let style: UIAlertAction.Style = args["destructive"] as? Bool == true ? .destructive : .default
      alert.addAction(UIAlertAction(title: args["label"] as? String, style: style) { _ in result(true) })
      presenter.present(alert, animated: !UIAccessibility.isReduceMotionEnabled)
    }
  }

  func createArgsCodec() -> FlutterMessageCodec & NSObjectProtocol {
    FlutterStandardMessageCodec.sharedInstance()
  }

  func create(withFrame frame: CGRect, viewIdentifier viewId: Int64, arguments args: Any?) -> FlutterPlatformView {
    CompanionControl(frame: frame, id: viewId, messenger: registrar.messenger(),
                     values: args as? [String: Any] ?? [:])
  }
}

private final class CompanionControl: NSObject, FlutterPlatformView {
  private let channel: FlutterMethodChannel
  private let control: UIControl
  private var values: [String: Any]

  init(frame: CGRect, id: Int64, messenger: FlutterBinaryMessenger, values: [String: Any]) {
    self.values = values
    channel = FlutterMethodChannel(name: "cognia/control/\(id)", binaryMessenger: messenger)
    control = values["items"] == nil ? UIButton(type: .system) : UISegmentedControl(items: [])
    super.init()
    control.frame = frame
    control.addTarget(self, action: #selector(activate),
                      for: control is UISegmentedControl ? .valueChanged : .primaryActionTriggered)
    channel.setMethodCallHandler { [weak self] call, result in
      guard call.method == "update", let values = call.arguments as? [String: Any]
      else { return result(FlutterMethodNotImplemented) }
      self?.values = values
      UIView.performWithoutAnimation {
        self?.configure()
        self?.control.layoutIfNeeded()
      }
      result(nil)
    }
    NotificationCenter.default.addObserver(self, selector: #selector(transparencyChanged(_:)),
      name: UIAccessibility.reduceTransparencyStatusDidChangeNotification, object: nil)
    configure()
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
    channel.setMethodCallHandler(nil)
  }

  func view() -> UIView { control }

  @objc private func activate() {
    guard control.isEnabled else { return }
    channel.invokeMethod("activate", arguments: (control as? UISegmentedControl)?.selectedSegmentIndex)
  }

  @objc private func transparencyChanged(_ notification: Notification) { configure() }

  private func configure() {
    control.isEnabled = values["enabled"] as? Bool ?? false
    if let segments = control as? UISegmentedControl, let items = values["items"] as? [String] {
      if segments.numberOfSegments != items.count {
        segments.removeAllSegments()
        for (index, title) in items.enumerated() {
          segments.insertSegment(withTitle: title, at: index, animated: false)
        }
      } else {
        for (index, title) in items.enumerated() { segments.setTitle(title, forSegmentAt: index) }
      }
      segments.selectedSegmentIndex = values["selected"] as? Int ?? 0
      return
    }
    guard let button = control as? UIButton else { return }
    let prominent = values["prominent"] as? Bool == true
    let compact = values["iconOnly"] as? Bool == true
    let label = values["label"] as? String
    var config = Self.configuration(prominent: prominent)
    config.cornerStyle = .capsule
    config.image = UIImage(systemName: values["symbol"] as? String ?? "")
    config.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: 17, weight: .semibold)
    config.title = compact ? nil : label
    config.imagePadding = compact ? 0 : 8
    if compact { config.contentInsets = .zero }
    if values["destructive"] as? Bool == true { config.baseForegroundColor = .systemRed }
    button.accessibilityLabel = label
    button.configuration = config
    button.titleLabel?.adjustsFontForContentSizeCategory = true
  }

  private static func configuration(prominent: Bool) -> UIButton.Configuration {
    let opaque = UIAccessibility.isReduceTransparencyEnabled
    #if compiler(>=6.2)
    if #available(iOS 26.0, *), !opaque {
      return prominent ? .prominentGlass() : .glass()
    }
    #endif
    if prominent { return .filled() }
    var config = UIButton.Configuration.plain()
    config.baseForegroundColor = .label
    if opaque {
      config.background.backgroundColor = .secondarySystemGroupedBackground
    } else {
      config.background.visualEffect = UIBlurEffect(style: .systemMaterial)
    }
    return config
  }
}
