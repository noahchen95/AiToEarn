limit_except GET { deny all; }
proxy_pass_request_headers off;
proxy_pass_request_body off;
proxy_set_header Host fabu.hnqct.cn;
proxy_set_header Content-Length '';
proxy_hide_header Set-Cookie;
proxy_hide_header Authorization;
