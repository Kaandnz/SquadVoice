//! Running process names for the "CS2 oynuyor" game activity. Kept free of Tauri so it
//! can be tested on its own; only names are returned, the frontend maps them to a game.

/// Lowercase, de-duplicated, sorted process names.
pub fn normalize_process_names<I, S>(names: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut out: Vec<String> = names
        .into_iter()
        .map(|n| n.as_ref().trim().to_lowercase())
        .filter(|n| !n.is_empty())
        .collect();
    out.sort();
    out.dedup();
    out
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn running_process_names() -> Vec<String> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, RefreshKind, System};
    let mut sys =
        System::new_with_specifics(RefreshKind::nothing().with_processes(ProcessRefreshKind::nothing()));
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    normalize_process_names(
        sys.processes()
            .values()
            .map(|p| p.name().to_string_lossy().into_owned()),
    )
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn running_process_names() -> Vec<String> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lowercases_dedups_and_sorts() {
        let names = normalize_process_names(["CS2.exe", "explorer.exe", "cs2.exe", "  ", "Steam.exe"]);
        assert_eq!(names, vec!["cs2.exe", "explorer.exe", "steam.exe"]);
    }

    #[test]
    fn empty_input_gives_empty_list() {
        assert!(normalize_process_names(Vec::<String>::new()).is_empty());
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    #[test]
    fn lists_real_processes_including_this_test() {
        let names = running_process_names();
        assert!(names.len() > 3, "expected several processes, got {names:?}");
        assert!(names.iter().all(|n| n == &n.to_lowercase()));
        let me = std::env::current_exe().unwrap();
        let me = me.file_name().unwrap().to_string_lossy().to_lowercase();
        assert!(names.contains(&me), "{me} should be running");
    }
}
