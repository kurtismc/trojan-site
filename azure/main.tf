terraform {
  required_version = ">= 1.6.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 3.116"
    }
  }
}

provider "azurerm" {
  features {}
}

variable "resource_group_name" {
  type        = string
  description = "Azure resource group for Trojan Phase 1."
  default     = "rg-trojan-phase1"
}

variable "location" {
  type        = string
  description = "Azure region."
  default     = "canadacentral"
}

variable "app_name" {
  type        = string
  description = "Container App name."
  default     = "trojan-agent-api"
}

variable "container_image" {
  type        = string
  description = "Container image for the Trojan backend API."
  default     = "mcr.microsoft.com/azuredocs/containerapps-helloworld:latest"
}

variable "azure_openai_endpoint" {
  type        = string
  description = "Azure OpenAI endpoint, for example https://name.openai.azure.com"
  default     = ""
}

variable "azure_openai_deployment" {
  type        = string
  description = "Azure OpenAI deployment name."
  default     = ""
}

variable "azure_openai_api_version" {
  type        = string
  description = "Azure OpenAI API version."
  default     = "2025-01-01-preview"
}

resource "azurerm_resource_group" "trojan" {
  name     = var.resource_group_name
  location = var.location
}

resource "azurerm_log_analytics_workspace" "trojan" {
  name                = "${var.app_name}-logs"
  location            = azurerm_resource_group.trojan.location
  resource_group_name = azurerm_resource_group.trojan.name
  sku                 = "PerGB2018"
  retention_in_days   = 30
}

resource "azurerm_container_app_environment" "trojan" {
  name                       = "${var.app_name}-env"
  location                   = azurerm_resource_group.trojan.location
  resource_group_name        = azurerm_resource_group.trojan.name
  log_analytics_workspace_id = azurerm_log_analytics_workspace.trojan.id
}

resource "azurerm_container_app" "trojan_api" {
  name                         = var.app_name
  container_app_environment_id = azurerm_container_app_environment.trojan.id
  resource_group_name          = azurerm_resource_group.trojan.name
  revision_mode                = "Single"

  ingress {
    external_enabled = true
    target_port      = 3000

    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = 0
    max_replicas = 2

    container {
      name   = "trojan-api"
      image  = var.container_image
      cpu    = 0.25
      memory = "0.5Gi"

      env {
        name  = "NODE_ENV"
        value = "production"
      }

      env {
        name  = "AZURE_OPENAI_ENDPOINT"
        value = var.azure_openai_endpoint
      }

      env {
        name  = "AZURE_OPENAI_DEPLOYMENT"
        value = var.azure_openai_deployment
      }

      env {
        name  = "AZURE_OPENAI_API_VERSION"
        value = var.azure_openai_api_version
      }
    }
  }
}

output "api_url" {
  description = "Public HTTPS URL for the Trojan API."
  value       = "https://${azurerm_container_app.trojan_api.latest_revision_fqdn}"
}
