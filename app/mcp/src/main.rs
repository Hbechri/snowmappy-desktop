//! The server an AI assistant starts to use SnowMapPy, over the Model Context Protocol. All of it
//! is in the engine (`snowmappy_mcp`); this program ships it beside the app.
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    // it starts itself again as the worker of a run
    match std::env::current_exe().map_err(Into::into).and_then(|me| snowmappy_mcp::run(&args, vec![me.into()])) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            // stdout belongs to the protocol: problems go to stderr
            eprintln!("snowmappy-mcp: {e}");
            ExitCode::FAILURE
        }
    }
}
