{{- define "store-woocommerce.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "store-woocommerce.fullname" -}}
{{- printf "%s-wp" .Values.storeId | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "store-woocommerce.mysql-fullname" -}}
{{- printf "%s-mysql" .Values.storeId | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "store-woocommerce.storeUrl" -}}
http{{ if .Values.tls }}s{{ end }}://{{ .Values.storeId }}.{{ .Values.domainBase }}
{{- end }}
