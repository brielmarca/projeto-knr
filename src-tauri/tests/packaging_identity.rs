use serde_json::Value;

#[test]
fn desktop_brand_keeps_stable_packaging_identifiers() {
    let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let main = config["app"]["windows"]
        .as_array()
        .unwrap()
        .iter()
        .find(|window| window["label"] == "main")
        .expect("missing main window");

    assert_eq!(config["productName"], "Flaivor Boost");
    assert_eq!(main["title"], "Flaivor Boost");
    assert!(config["bundle"]["shortDescription"]
        .as_str()
        .unwrap()
        .contains("Flaivor Boost"));
    assert!(env!("CARGO_PKG_DESCRIPTION").contains("Flaivor Boost"));

    assert_eq!(env!("CARGO_PKG_NAME"), "krz-boost");
    assert_eq!(config["mainBinaryName"], "krz-boost");
    assert_eq!(config["identifier"], "app.krz.boost");
}

#[test]
fn distribution_uses_embedded_frontend_and_single_nsis_setup() {
    let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    assert_eq!(config["build"]["frontendDist"], "../dist");
    assert_eq!(config["bundle"]["targets"], serde_json::json!(["nsis"]));
    assert_eq!(
        config["bundle"]["windows"]["nsis"]["installMode"],
        "currentUser"
    );
    assert_eq!(
        config["bundle"]["windows"]["webviewInstallMode"]["type"],
        "embedBootstrapper"
    );
    assert_eq!(
        config["bundle"]["windows"]["webviewInstallMode"]["silent"],
        true
    );
    assert_eq!(config["app"]["withGlobalTauri"], false);
}
