use serde_json::{json, Value};
use tauri::ipc::{CallbackFn, InvokeBody};
use tauri::test::{get_ipc_response, mock_builder, MockRuntime, INVOKE_KEY};
use tauri::webview::InvokeRequest;
use tauri::{WebviewUrl, WebviewWindow, WebviewWindowBuilder};

fn request(url: &str) -> InvokeRequest {
    request_command(url, "collect_system_snapshot")
}

fn request_command(url: &str, command: &str) -> InvokeRequest {
    InvokeRequest {
        cmd: command.into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: url.parse().unwrap(),
        body: InvokeBody::default(),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_string(),
    }
}

fn invoke(window: &WebviewWindow<MockRuntime>, url: &str) -> Result<Value, Value> {
    get_ipc_response(window, request(url)).map(|body| body.deserialize().unwrap())
}

#[test]
fn real_handler_and_capability_allow_only_local_main_window() {
    // Use the production registration and generated ACL, not a permissive test context.
    let app = super::builder(mock_builder())
        .build(tauri::generate_context!())
        .unwrap();
    let main = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default())
        .build()
        .unwrap();
    let other = WebviewWindowBuilder::new(&app, "other", WebviewUrl::default())
        .build()
        .unwrap();
    let local_url = if cfg!(windows) {
        "http://tauri.localhost"
    } else {
        "tauri://localhost"
    };

    let result = invoke(&main, local_url);
    if cfg!(windows) {
        let snapshot = result.expect("local main must reach the native Windows collector");
        assert_eq!(snapshot["schemaVersion"], json!(1));
        assert!(snapshot["memory"]["totalBytes"].as_u64().unwrap() > 0);
        assert!(snapshot["cpu"]["logicalCoreCount"].as_u64().unwrap() > 0);
        assert!(snapshot["cpu"]["sampleDurationMs"].as_u64().unwrap() >= 250);
        let storage = &snapshot["storage"];
        let total = storage["totalBytes"].as_u64().unwrap();
        let free = storage["freeBytes"].as_u64().unwrap();
        assert!(total > 0 && free <= total);
        assert_eq!(storage["usedBytes"].as_u64().unwrap(), total - free);
        assert!((0.0..=100.0).contains(&storage["freePercent"].as_f64().unwrap()));
        assert_eq!(storage["volume"].as_str().unwrap().len(), 2);
        let gpus = snapshot["gpus"].as_array().unwrap();
        assert!(gpus.len() <= 32);
        for gpu in gpus {
            assert!(!gpu["name"].as_str().unwrap().is_empty());
            assert!(gpu["manufacturer"].is_null() || gpu["manufacturer"].is_string());
            assert!(gpu["vramBytes"].is_null() || gpu["vramBytes"].as_u64().unwrap() > 0);
        }
        let processes = snapshot["processes"].as_array().unwrap();
        assert!(processes.len() <= 128);
        for process in processes {
            assert!(process["pid"].as_u64().unwrap() > 0);
            assert!(!process["name"].as_str().unwrap().is_empty());
            assert!(process["workingSetBytes"].as_u64().is_some());
            assert_eq!(process.as_object().unwrap().len(), 3);
        }
        assert_eq!(snapshot.as_object().unwrap().len(), 7);
    } else {
        assert_eq!(result, Err(json!({ "code": "UNSUPPORTED_PLATFORM" })));
    }

    let services: Value = get_ipc_response(
        &main,
        request_command(local_url, "collect_service_candidates"),
    )
    .unwrap()
    .deserialize()
    .unwrap();
    if cfg!(windows) {
        if let Some(rows) = services.as_array() {
            assert_eq!(rows.len(), 5);
        } else {
            assert!(services.is_null());
        }
    } else {
        assert!(services.is_null());
    }
    for (window, url) in [(&other, local_url), (&main, "https://example.com")] {
        let rejection =
            get_ipc_response(window, request_command(url, "collect_service_candidates"));
        assert!(rejection.is_err());
    }

    for result in [
        invoke(&other, local_url),
        invoke(&main, "https://example.com"),
    ] {
        let error = result.expect_err("unprivileged context must be denied");
        let message = error
            .as_str()
            .expect("Tauri ACL rejection must precede collection");
        assert!(
            message.contains("not allowed"),
            "unexpected error: {message}"
        );
    }
}
