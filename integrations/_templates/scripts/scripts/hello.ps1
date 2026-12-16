# Example script tool: prints a greeting as JSON. Replace it with your own script.
param([Parameter(Mandatory = $true)][string]$Name)
@{ greeting = "Hello, $Name" } | ConvertTo-Json -Compress
