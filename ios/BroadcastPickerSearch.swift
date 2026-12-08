import UIKit

func findBroadcastButton(in view: UIView) -> UIButton? {
  if let button = view as? UIButton {
    return button
  }
  for child in view.subviews {
    if let found = findBroadcastButton(in: child) {
      return found
    }
  }
  return nil
}
